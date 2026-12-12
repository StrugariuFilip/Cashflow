from app.models.user import User

from conftest import login_headers, register_user


def test_register_hashes_password_and_login_returns_token(client, db_session):
    response = client.post(
        "/api/v1/auth/register",
        json={
            "first_name": "  Alex ",
            "last_name": "  Doe  ",
            "email": " alex@example.com ",
            "password": "correct-horse-42",
        },
    )

    assert response.status_code == 201
    assert response.json()["first_name"] == "Alex"
    user = db_session.query(User).filter_by(email="alex@example.com").one()
    assert user.password_hash != "correct-horse-42"

    login = client.post(
        "/api/v1/auth/login",
        json={"email": "alex@example.com", "password": "correct-horse-42"},
    )
    assert login.status_code == 200
    assert login.json()["token_type"] == "bearer"
    assert login.json()["access_token"]


def test_register_rejects_duplicate_email_and_invalid_input(client):
    register_user(client)

    duplicate = client.post(
        "/api/v1/auth/register",
        json={
            "first_name": "Other",
            "last_name": "Person",
            "email": "person@example.com",
            "password": "correct-horse-42",
        },
    )
    invalid = client.post(
        "/api/v1/auth/register",
        json={
            "first_name": "",
            "last_name": "Person",
            "email": "not-an-email",
            "password": "short",
        },
    )

    assert duplicate.status_code == 409
    assert invalid.status_code == 422


def test_login_rejects_wrong_password(client):
    register_user(client)

    response = client.post(
        "/api/v1/auth/login",
        json={"email": "person@example.com", "password": "wrong-password"},
    )

    assert response.status_code == 401


def test_transaction_crud_requires_authentication_and_validates_input(client):
    register_user(client)
    headers = login_headers(client)
    payload = {
        "type": "expense",
        "amount": "24.50",
        "category": "Food",
        "description": "Lunch",
        "transaction_date": "2026-12-01",
    }

    assert client.get("/api/v1/transactions").status_code == 401
    invalid = client.post(
        "/api/v1/transactions",
        headers=headers,
        json={**payload, "amount": "-1"},
    )
    assert invalid.status_code == 422

    created = client.post("/api/v1/transactions", headers=headers, json=payload)
    assert created.status_code == 201
    transaction = created.json()
    transaction_id = transaction["id"]
    assert transaction["amount"] == "24.50"

    listed = client.get("/api/v1/transactions", headers=headers)
    assert [item["id"] for item in listed.json()] == [transaction_id]

    patched = client.patch(
        f"/api/v1/transactions/{transaction_id}",
        headers=headers,
        json={"description": "Dinner"},
    )
    assert patched.status_code == 200
    assert patched.json()["description"] == "Dinner"

    replaced = client.put(
        f"/api/v1/transactions/{transaction_id}",
        headers=headers,
        json={**payload, "description": "Updated lunch"},
    )
    assert replaced.status_code == 200
    assert replaced.json()["description"] == "Updated lunch"

    deleted = client.delete(
        f"/api/v1/transactions/{transaction_id}", headers=headers
    )
    assert deleted.status_code == 204
    assert client.get("/api/v1/transactions", headers=headers).json() == []


def test_users_cannot_read_or_change_each_others_transactions(client):
    register_user(client, "first@example.com")
    first_headers = login_headers(client, "first@example.com")
    register_user(client, "second@example.com")
    second_headers = login_headers(client, "second@example.com")
    created = client.post(
        "/api/v1/transactions",
        headers=first_headers,
        json={
            "type": "income",
            "amount": "100.00",
            "category": "Work",
            "description": "Pay",
            "transaction_date": "2026-12-01",
        },
    )
    transaction_id = created.json()["id"]

    assert client.get("/api/v1/transactions", headers=second_headers).json() == []
    assert client.get(
        f"/api/v1/transactions/{transaction_id}", headers=second_headers
    ).status_code == 404
    assert client.patch(
        f"/api/v1/transactions/{transaction_id}",
        headers=second_headers,
        json={"description": "Stolen"},
    ).status_code == 404
    assert client.delete(
        f"/api/v1/transactions/{transaction_id}", headers=second_headers
    ).status_code == 404
