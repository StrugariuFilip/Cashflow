from datetime import date

import pytest
from sqlalchemy import text

from app.database import Base
from app.models.category_budget import CategoryBudget
from app.models.password_reset import PasswordResetToken
from app.models.reward_claim import RewardClaim
from app.models.savings_contribution import SavingsContribution
from app.models.savings_goal import SavingsGoal
from app.models.social import Friendship, SocialGroup, SocialGroupActivity, SocialGroupInvite, SocialGroupMember
from app.models.transaction import Transaction
from app.models.user import User
from conftest import login_headers, register_user

PASSWORD = "correct-horse-42"


def all_rows(db_session):
    db_session.expire_all()
    return {table.name: set(db_session.execute(table.select()).all()) for table in Base.metadata.sorted_tables}


@pytest.fixture()
def two_accounts(client, db_session):
    # SQLite ignores foreign keys, and so the cascades, unless asked.
    db_session.execute(text("PRAGMA foreign_keys=ON"))
    assert db_session.execute(text("PRAGMA foreign_keys")).scalar() == 1

    user_id = register_user(client)["id"]
    friend_id = register_user(client, email="friend@example.com")["id"]
    for owner_id, other_id in ((user_id, friend_id), (friend_id, user_id)):
        goal = SavingsGoal(user_id=owner_id, title="Trip", target_amount=100, current_amount=10)
        group = SocialGroup(owner_user_id=owner_id, name=f"Group of {owner_id}", group_type="savings", target_amount=100)
        db_session.add_all([goal, group])
        db_session.flush()
        db_session.add_all([
            Transaction(user_id=owner_id, type="expense", amount=10, category="Food", transaction_date=date.today()),
            SavingsContribution(goal_id=goal.id, amount=10),
            CategoryBudget(user_id=owner_id, category="Food", monthly_limit=100),
            RewardClaim(user_id=owner_id, action_id="first-goal-created", xp=500),
            PasswordResetToken(user_id=owner_id, token_hash=str(owner_id), expires_at=goal.created_at, created_at=goal.created_at),
            SocialGroupMember(group_id=group.id, user_id=owner_id, role="owner"),
            SocialGroupMember(group_id=group.id, user_id=other_id, role="member"),
            SocialGroupInvite(group_id=group.id, invited_user_id=other_id, invited_by_user_id=owner_id, status="accepted"),
            SocialGroupActivity(group_id=group.id, user_id=owner_id, activity_type="contribution", amount=20),
            SocialGroupActivity(group_id=group.id, user_id=other_id, activity_type="contribution", amount=5),
        ])
    db_session.add(Friendship(requester_user_id=user_id, addressee_user_id=friend_id, status="accepted"))
    db_session.commit()
    assert all(all_rows(db_session).values()), "Every table needs data, so that a new one is not forgotten here."
    return user_id, friend_id


def test_wrong_password_deletes_nothing(client, db_session, two_accounts):
    headers = login_headers(client)
    before = all_rows(db_session)

    wrong = client.request("DELETE", "/api/v1/users/me", headers=headers, json={"password": "wrong-password"})
    missing = client.request("DELETE", "/api/v1/users/me", headers=headers, json={})
    logged_out = client.request("DELETE", "/api/v1/users/me", json={"password": PASSWORD})

    assert (wrong.status_code, wrong.json()["detail"]) == (403, "The password is incorrect.")
    assert missing.status_code == 422
    assert logged_out.status_code == 401
    assert all_rows(db_session) == before


def test_deleting_an_account_removes_all_its_data_and_keeps_the_rest(client, db_session, two_accounts):
    user_id, friend_id = two_accounts
    headers, friend = login_headers(client), login_headers(client, email="friend@example.com")
    own_group_id = db_session.query(SocialGroup.id).filter_by(owner_user_id=user_id).scalar()
    friend_group_id = db_session.query(SocialGroup.id).filter_by(owner_user_id=friend_id).scalar()
    before = all_rows(db_session)

    response = client.request("DELETE", "/api/v1/users/me", headers=headers, json={"password": PASSWORD})

    assert response.status_code == 204
    after = all_rows(db_session)
    own_goal_ids = {row.id for row in before["savings_goals"] if row.user_id == user_id}
    for table in Base.metadata.sorted_tables:
        links = {column.name: user_id for column in table.columns if column.references(User.__table__.c.id)}

        def belongs_to_user(row):
            values = row._mapping
            return (
                any(values[name] == linked for name, linked in links.items())
                or (table.name == "users" and values["id"] == user_id)
                or values.get("goal_id") in own_goal_ids
                or values.get("group_id") == own_group_id
            )

        assert after[table.name] == {row for row in before[table.name] if not belongs_to_user(row)}, table.name

    assert client.get("/api/v1/users/me", headers=headers).status_code == 401
    assert client.post("/api/v1/auth/login", json={"email": "person@example.com", "password": PASSWORD}).status_code == 401
    assert client.get(f"/api/v1/social/groups/{own_group_id}", headers=friend).status_code == 404
    group = client.get(f"/api/v1/social/groups/{friend_group_id}", headers=friend).json()
    assert group["total_contributed"] == "20.00"
    assert [member["user_id"] for member in group["members"] + group["former_members"]] == [friend_id]
    assert client.get("/api/v1/social/friends", headers=friend).json() == []


def test_a_failed_deletion_keeps_the_transactions(client, db_session, two_accounts, monkeypatch):
    from sqlalchemy.exc import SQLAlchemyError

    headers = login_headers(client)
    before = all_rows(db_session)

    def fail(_instance):
        raise SQLAlchemyError("deletion failed")

    monkeypatch.setattr(db_session, "delete", fail)
    response = client.request("DELETE", "/api/v1/users/me", headers=headers, json={"password": PASSWORD})

    assert response.status_code == 500
    assert all_rows(db_session) == before
