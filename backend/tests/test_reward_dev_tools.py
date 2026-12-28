import pytest

from app.models.reward_claim import RewardClaim
from app.models.user import User

from conftest import login_headers, register_user

CLAIMS = "/api/v1/users/me/reward-claims"


@pytest.mark.parametrize("value", [None, "false", ""])
def test_dev_tools_are_hidden_unless_enabled(client, db_session, monkeypatch, value):
    if value is None:
        monkeypatch.delenv("ALLOW_DEV_TOOLS", raising=False)
    else:
        monkeypatch.setenv("ALLOW_DEV_TOOLS", value)
    user = register_user(client)
    headers = login_headers(client)
    db_session.add(RewardClaim(user_id=user["id"], action_id="first-goal-created", xp=50))
    db_session.commit()

    assert client.post(f"{CLAIMS}/test-xp", headers=headers).status_code == 404
    assert client.delete(CLAIMS, headers=headers).status_code == 404
    assert client.post(f"{CLAIMS}/test-xp").status_code == 404
    assert [claim.xp for claim in db_session.query(RewardClaim)] == [50]


def test_dev_tools_require_a_login(client, monkeypatch):
    monkeypatch.setenv("ALLOW_DEV_TOOLS", "true")

    assert client.post(f"{CLAIMS}/test-xp").status_code in (401, 403)
    assert client.delete(CLAIMS).status_code in (401, 403)


def test_test_xp_adds_up_and_reset_only_clears_the_current_user(client, db_session, monkeypatch):
    monkeypatch.setenv("ALLOW_DEV_TOOLS", "true")
    register_user(client)
    register_user(client, email="other@example.com")
    headers = login_headers(client)
    other_headers = login_headers(client, email="other@example.com")

    client.post(f"{CLAIMS}/test-xp", headers=other_headers)
    assert client.post(f"{CLAIMS}/test-xp", headers=headers).json() == {"xp_awarded": 100, "total_xp": 100}
    assert client.post(f"{CLAIMS}/test-xp", headers=headers).json() == {"xp_awarded": 100, "total_xp": 200}

    leaderboard = client.get("/api/v1/users/leaderboard", headers=headers).json()
    assert [(entry["relationship"], entry["xp"]) for entry in leaderboard] == [("self", 200), ("none", 100)]

    assert client.delete(CLAIMS, headers=headers).status_code == 204
    assert client.delete(CLAIMS, headers=headers).status_code == 204
    other = db_session.query(User).filter_by(email="other@example.com").one()
    assert [(claim.user_id, claim.xp) for claim in db_session.query(RewardClaim)] == [(other.id, 100)]


def test_test_xp_cannot_be_claimed_as_a_normal_reward(client, monkeypatch):
    monkeypatch.setenv("ALLOW_DEV_TOOLS", "true")
    register_user(client)

    response = client.post(CLAIMS, json={"action_id": "test-xp:1"}, headers=login_headers(client))

    assert response.status_code == 422
