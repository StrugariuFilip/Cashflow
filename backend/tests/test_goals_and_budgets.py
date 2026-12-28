from datetime import date

from conftest import login_headers, register_user


def test_goal_reaches_100_percent_only_with_the_full_amount(client):
    register_user(client)
    headers = login_headers(client)
    goal = client.post("/api/v1/goals", headers=headers, json={"title": "Trip", "target_amount": "2000"}).json()
    contributions = f"/api/v1/goals/{goal['id']}/contributions"

    almost = client.post(contributions, headers=headers, json={"amount": "1999"}).json()
    complete = client.post(contributions, headers=headers, json={"amount": "1"}).json()

    assert almost["progress_percentage"] == 99.9
    assert complete["progress_percentage"] == 100


def test_budget_reaches_100_percent_only_with_the_full_amount(client):
    register_user(client)
    headers = login_headers(client)
    client.post("/api/v1/budgets", headers=headers, json={"category": "Food", "monthly_limit": "2000"})
    client.post(
        "/api/v1/transactions",
        headers=headers,
        json={"type": "expense", "amount": "1999", "category": "Food", "transaction_date": date.today().isoformat()},
    )

    budget = client.get("/api/v1/budgets", headers=headers).json()[0]

    assert budget["remaining_amount"] == "1.00"
    assert budget["progress_percentage"] == 99.9
