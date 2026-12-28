from datetime import date

from app.models.social import SocialGroupActivity, SocialGroupMember
from app.models.user import User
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


def test_group_members_show_what_each_one_added(client, db_session):
    register_user(client)
    register_user(client, email="friend@example.com")
    owner, friend = login_headers(client), login_headers(client, email="friend@example.com")
    friend_id = db_session.query(User).filter_by(email="friend@example.com").one().id
    food = {"type": "expense", "category": "Food", "transaction_date": date.today().isoformat()}
    amounts = {}
    for payload in ({"group_type": "savings"}, {"group_type": "spending", "category": "Food"}):
        group = client.post("/api/v1/social/groups", headers=owner, json={"name": "Plan", "target_amount": "100", **payload}).json()
        db_session.add(SocialGroupMember(group_id=group["id"], user_id=friend_id, role="member"))
        db_session.commit()
        for headers, amount in ((owner, "10"), (owner, "5.50"), (friend, "20")):
            if payload["group_type"] == "savings":
                client.post(f"/api/v1/social/groups/{group['id']}/activities", headers=headers, json={"amount": amount})
            else:
                client.post("/api/v1/transactions", headers=headers, json={**food, "amount": amount})
        detail = client.get(f"/api/v1/social/groups/{group['id']}", headers=owner).json()
        total = detail["total_contributed"] if payload["group_type"] == "savings" else detail["current_period_spending"]
        amounts[payload["group_type"]] = ([member["contributed_amount"] for member in detail["members"]], total)

    assert amounts == {"savings": (["15.50", "20.00"], "35.50"), "spending": (["15.50", "20.00"], "35.50")}


def test_people_who_left_a_group_keep_their_name_and_savings(client, db_session):
    register_user(client)
    register_user(client, email="friend@example.com")
    owner, friend = login_headers(client), login_headers(client, email="friend@example.com")
    left = db_session.query(User).filter_by(email="friend@example.com").one()
    left.first_name, left.equipped_profile_frame_id = "Ana", "orbit-frame"
    group_id = client.post("/api/v1/social/groups", headers=owner, json={"name": "Trip", "target_amount": "100", "group_type": "savings"}).json()["id"]
    db_session.add(SocialGroupMember(group_id=group_id, user_id=left.id, role="member"))
    db_session.add(SocialGroupActivity(group_id=group_id, user_id=999, activity_type="contribution", amount=5))
    db_session.commit()
    client.post(f"/api/v1/social/groups/{group_id}/activities", headers=friend, json={"amount": "20"})
    client.delete(f"/api/v1/social/groups/{group_id}/leave", headers=friend)

    detail = client.get(f"/api/v1/social/groups/{group_id}", headers=owner).json()

    assert detail["total_contributed"] == "25.00"
    assert len(detail["members"]) == 1
    assert [(person["first_name"], person["equipped_profile_frame_id"], person["contributed_amount"]) for person in detail["former_members"]] == [
        ("Ana", "orbit-frame", "20.00"),
        ("Deleted", None, "5.00"),
    ]
