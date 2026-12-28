import base64
from datetime import date
from uuid import uuid4

from fastapi import APIRouter, Depends, File, HTTPException, Response, UploadFile, status
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import func, or_
from sqlalchemy.exc import IntegrityError, SQLAlchemyError
from sqlalchemy.orm import Session

from app.core.dependencies import get_current_user, get_db, require_dev_tools
from app.core.security import verify_password
from app.models.user import User
from app.models.category_budget import CategoryBudget
from app.models.reward_claim import RewardClaim
from app.models.social import Friendship, SocialGroup, SocialGroupActivity
from app.models.savings_goal import SavingsGoal
from app.models.transaction import Transaction
from app.schemas.user import AccountDelete, UserProfileUpdate, UserResponse

router = APIRouter(prefix="/users", tags=["users"])

XP_PER_POINT = 10


class LeaderboardEntry(BaseModel):
    user_id: int
    name: str
    xp: int
    avatar_data: str | None
    equipped_title_id: str | None
    equipped_profile_frame_id: str | None
    relationship: str = "none"


class EquippedCosmeticsUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    equipped_title_id: str | None = Field(default=None, pattern="^(steady-builder|cashflow-legend)?$")
    equipped_profile_frame_id: str | None = Field(default=None, pattern="^(orbit-frame|legend-aura)?$")


class RewardClaimRequest(BaseModel):
    action_id: str = Field(min_length=1, max_length=100)


class RewardClaimResponse(BaseModel):
    xp_awarded: int
    total_xp: int


class RewardQuestStatusResponse(BaseModel):
    has_accepted_friend: bool
    has_group_task: bool


@router.get("/leaderboard", response_model=list[LeaderboardEntry])
def get_leaderboard(current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    xp_total = func.coalesce(func.sum(RewardClaim.xp), 0)
    rows = (
        db.query(User.id, User.first_name, User.last_name, User.avatar_data, User.equipped_title_id, User.equipped_profile_frame_id, xp_total.label("xp"))
        .outerjoin(RewardClaim, RewardClaim.user_id == User.id)
        .group_by(User.id, User.first_name, User.last_name, User.avatar_data, User.equipped_title_id, User.equipped_profile_frame_id)
        .filter(User.id != current_user.id)
        .having(xp_total > 0)
        .order_by(xp_total.desc(), User.id.asc())
        .limit(49)
        .all()
    )
    rows = list(rows)
    current_xp = db.query(func.coalesce(func.sum(RewardClaim.xp), 0)).filter(RewardClaim.user_id == current_user.id).scalar() or 0
    rows.append((current_user.id, current_user.first_name, current_user.last_name, current_user.avatar_data, current_user.equipped_title_id, current_user.equipped_profile_frame_id, current_xp))
    rows.sort(key=lambda row: (-int(row[6]), row[0]))
    user_ids = [row[0] for row in rows]
    relationships = db.query(Friendship).filter(
        ((Friendship.requester_user_id == current_user.id) & (Friendship.addressee_user_id.in_(user_ids)))
        | ((Friendship.addressee_user_id == current_user.id) & (Friendship.requester_user_id.in_(user_ids)))
    ).all() if user_ids else []
    relationship_by_user = {}
    for friendship in relationships:
        other_id = friendship.addressee_user_id if friendship.requester_user_id == current_user.id else friendship.requester_user_id
        relationship_by_user[other_id] = "friends" if friendship.status == "accepted" else "outgoing" if friendship.requester_user_id == current_user.id else "incoming"
    return [LeaderboardEntry(user_id=user_id, name=f"{first_name} {last_name}".strip(), xp=int(xp), avatar_data=avatar, equipped_title_id=title_id, equipped_profile_frame_id=frame_id, relationship="self" if user_id == current_user.id else relationship_by_user.get(user_id, "none")) for user_id, first_name, last_name, avatar, title_id, frame_id, xp in rows]


@router.patch("/me/cosmetics", response_model=UserResponse)
def update_equipped_cosmetics(payload: EquippedCosmeticsUpdate, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    current_user.equipped_title_id = payload.equipped_title_id
    current_user.equipped_profile_frame_id = payload.equipped_profile_frame_id
    try:
        db.commit()
        db.refresh(current_user)
    except SQLAlchemyError as exc:
        db.rollback()
        raise HTTPException(status_code=status.HTTP_500_INTERNAL_SERVER_ERROR, detail="Could not update your equipped profile rewards.") from exc
    return current_user


@router.post("/me/reward-claims", response_model=RewardClaimResponse)
def claim_reward(
    payload: RewardClaimRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    action_id = payload.action_id
    existing = db.query(RewardClaim).filter_by(user_id=current_user.id, action_id=action_id).first()
    if existing:
        total = db.query(func.coalesce(func.sum(RewardClaim.xp), 0)).filter_by(user_id=current_user.id).scalar() or 0
        return RewardClaimResponse(xp_awarded=0, total_xp=int(total))

    if action_id.startswith("daily-transaction:"):
        today = date.today()
        if action_id != f"daily-transaction:{today.isoformat()}" or not db.query(Transaction.id).filter_by(user_id=current_user.id, transaction_date=today).first():
            raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Log a transaction today before claiming this reward.")
        points = 25
    elif action_id.startswith("check-in:"):
        today = date.today()
        if action_id != f"check-in:{today.isoformat()}":
            raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="A check-in can only be claimed for today.")
        points = 25
    elif action_id.startswith("weekly-challenge:"):
        today = date.today()
        week_start = date.fromordinal(today.toordinal() - today.weekday())
        if action_id != f"weekly-challenge:{week_start.isoformat()}":
            raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="The weekly reward is available for the current week only.")
        points = 80
    elif action_id == "first-goal-created":
        if not db.query(SavingsGoal.id).filter_by(user_id=current_user.id).first():
            raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Create a savings goal before claiming this reward.")
        points = 50
    elif action_id == "first-budget-created":
        if not db.query(CategoryBudget.id).filter_by(user_id=current_user.id).first():
            raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Set a monthly limit before claiming this reward.")
        points = 50
    elif action_id == "first-friend-accepted":
        friendship = db.query(Friendship.id).filter(
            Friendship.status == "accepted",
            or_(Friendship.requester_user_id == current_user.id, Friendship.addressee_user_id == current_user.id),
        ).first()
        if friendship is None:
            raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Accept a friend request before claiming this reward.")
        points = 40
    elif action_id == "first-group-task":
        contribution = db.query(SocialGroupActivity.id).join(
            SocialGroup, SocialGroup.id == SocialGroupActivity.group_id,
        ).filter(
            SocialGroupActivity.user_id == current_user.id,
            SocialGroupActivity.activity_type == "contribution",
            SocialGroup.group_type == "savings",
        ).first()
        if contribution is None:
            raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Add savings to a shared goal before claiming this reward.")
        points = 50
    elif action_id.startswith("goal-completed:"):
        try:
            goal_id = int(action_id.split(":", 1)[1])
        except ValueError as exc:
            raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="Invalid goal reward.") from exc
        goal = db.query(SavingsGoal).filter_by(id=goal_id, user_id=current_user.id).first()
        if goal is None or goal.current_amount < goal.target_amount:
            raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Complete your savings goal before claiming this reward.")
        points = 100
    else:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="Unknown reward action.")

    xp = points * XP_PER_POINT
    db.add(RewardClaim(user_id=current_user.id, action_id=action_id, xp=xp))
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        xp = 0
    except SQLAlchemyError as exc:
        db.rollback()
        raise HTTPException(status_code=status.HTTP_500_INTERNAL_SERVER_ERROR, detail="Could not save your reward.") from exc

    total = db.query(func.coalesce(func.sum(RewardClaim.xp), 0)).filter_by(user_id=current_user.id).scalar() or 0
    return RewardClaimResponse(xp_awarded=xp, total_xp=int(total))


@router.post("/me/reward-claims/test-xp", response_model=RewardClaimResponse, dependencies=[Depends(require_dev_tools)])
def add_test_xp(current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    db.add(RewardClaim(user_id=current_user.id, action_id=f"test-xp:{uuid4()}", xp=100))
    try:
        db.commit()
    except SQLAlchemyError as exc:
        db.rollback()
        raise HTTPException(status_code=status.HTTP_500_INTERNAL_SERVER_ERROR, detail="Could not add test XP.") from exc
    total = db.query(func.coalesce(func.sum(RewardClaim.xp), 0)).filter_by(user_id=current_user.id).scalar() or 0
    return RewardClaimResponse(xp_awarded=100, total_xp=int(total))


@router.delete("/me/reward-claims", status_code=status.HTTP_204_NO_CONTENT, dependencies=[Depends(require_dev_tools)])
def reset_reward_claims(current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    try:
        db.query(RewardClaim).filter_by(user_id=current_user.id).delete()
        db.commit()
    except SQLAlchemyError as exc:
        db.rollback()
        raise HTTPException(status_code=status.HTTP_500_INTERNAL_SERVER_ERROR, detail="Could not reset your rewards.") from exc
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get("/me/quest-status", response_model=RewardQuestStatusResponse)
def get_reward_quest_status(current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    has_accepted_friend = db.query(Friendship.id).filter(
        Friendship.status == "accepted",
        or_(Friendship.requester_user_id == current_user.id, Friendship.addressee_user_id == current_user.id),
    ).first() is not None
    has_group_task = db.query(SocialGroupActivity.id).join(
        SocialGroup, SocialGroup.id == SocialGroupActivity.group_id,
    ).filter(
        SocialGroupActivity.user_id == current_user.id,
        SocialGroupActivity.activity_type == "contribution",
        SocialGroup.group_type == "savings",
    ).first() is not None
    return RewardQuestStatusResponse(has_accepted_friend=has_accepted_friend, has_group_task=has_group_task)


@router.get("/me", response_model=UserResponse)
def get_my_profile(current_user: User = Depends(get_current_user)):
    return current_user


@router.patch("/me", response_model=UserResponse)
def update_my_profile(
    profile_data: UserProfileUpdate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    current_user.first_name = profile_data.first_name
    current_user.last_name = profile_data.last_name
    try:
        db.commit()
        db.refresh(current_user)
    except SQLAlchemyError:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Could not save your profile details.",
        )
    return current_user


@router.delete("/me", status_code=status.HTTP_204_NO_CONTENT)
def delete_my_account(
    payload: AccountDelete,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if not verify_password(payload.password, current_user.password_hash):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="The password is incorrect.")
    try:
        # transactions.user_id is the only link to users without ON DELETE CASCADE.
        db.query(Transaction).filter_by(user_id=current_user.id).delete()
        db.delete(current_user)
        db.commit()
    except SQLAlchemyError as exc:
        db.rollback()
        raise HTTPException(status_code=status.HTTP_500_INTERNAL_SERVER_ERROR, detail="Could not delete your account.") from exc
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.put("/me/avatar", response_model=UserResponse)
async def upload_profile_avatar(
    file: UploadFile = File(...),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    allowed_types = {
        "image/jpeg": ("jpg", b"\xff\xd8\xff"),
        "image/png": ("png", b"\x89PNG\r\n\x1a\n"),
        "image/webp": ("webp", b"RIFF"),
    }
    signature = allowed_types.get(file.content_type or "")
    if signature is None:
        raise HTTPException(
            status_code=status.HTTP_415_UNSUPPORTED_MEDIA_TYPE,
            detail="Upload a JPG, PNG, or WebP image.",
        )

    image = await file.read(2 * 1024 * 1024 + 1)
    if len(image) > 2 * 1024 * 1024:
        raise HTTPException(
            status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            detail="The profile photo must be 2 MB or smaller.",
        )

    extension, magic_bytes = signature
    is_valid_image = image.startswith(magic_bytes)
    if extension == "webp":
        is_valid_image = is_valid_image and image[8:12] == b"WEBP"
    if not is_valid_image:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="The selected file is not a valid image of the declared type.",
        )

    current_user.avatar_data = (
        f"data:{file.content_type};base64,{base64.b64encode(image).decode('ascii')}"
    )
    try:
        db.commit()
        db.refresh(current_user)
    except SQLAlchemyError:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Could not save the profile photo.",
        )
    finally:
        await file.close()

    return current_user


@router.delete("/me/avatar", status_code=status.HTTP_204_NO_CONTENT)
def delete_profile_avatar(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    current_user.avatar_data = None
    try:
        db.commit()
    except SQLAlchemyError:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Could not remove the profile photo.",
        )
    return Response(status_code=status.HTTP_204_NO_CONTENT)
