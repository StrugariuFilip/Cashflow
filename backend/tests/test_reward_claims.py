from datetime import date, timedelta

from app.models.category_budget import CategoryBudget
from app.models.savings_goal import SavingsGoal
from app.models.social import Friendship, SocialGroup, SocialGroupActivity
from app.models.transaction import Transaction

from conftest import login_headers, register_user


def test_every_action_awards_its_xp_once(client, db_session):
    user_id = register_user(client)["id"]
    friend_id = register_user(client, email="friend@example.com")["id"]
    headers = login_headers(client)
    today = date.today()
    goal = SavingsGoal(user_id=user_id, title="Trip", target_amount=100, current_amount=100)
    group = SocialGroup(owner_user_id=user_id, name="Holiday", group_type="savings", target_amount=100)
    db_session.add_all([
        goal,
        group,
        CategoryBudget(user_id=user_id, category="Food", monthly_limit=100),
        Friendship(requester_user_id=user_id, addressee_user_id=friend_id, status="accepted"),
        Transaction(user_id=user_id, type="expense", amount=10, category="Food", transaction_date=today),
    ])
    db_session.flush()
    db_session.add(SocialGroupActivity(group_id=group.id, user_id=user_id, activity_type="contribution", amount=10))
    db_session.commit()

    expected = {
        f"daily-transaction:{today.isoformat()}": 250,
        f"check-in:{today.isoformat()}": 250,
        f"weekly-challenge:{(today - timedelta(days=today.weekday())).isoformat()}": 800,
        "first-goal-created": 500,
        "first-budget-created": 500,
        "first-friend-accepted": 400,
        "first-group-task": 500,
        f"goal-completed:{goal.id}": 1000,
    }

    def claim_all():
        return {action: client.post("/api/v1/users/me/reward-claims", json={"action_id": action}, headers=headers).json()["xp_awarded"] for action in expected}

    assert claim_all() == expected
    assert set(claim_all().values()) == {0}
    assert client.get("/api/v1/users/leaderboard", headers=headers).json()[0]["xp"] == sum(expected.values())
