import base64
from datetime import date

from fastapi import APIRouter, Depends, File, HTTPException, Response, UploadFile, status
from pydantic import BaseModel, Field
from sqlalchemy import func
from sqlalchemy.exc import IntegrityError, SQLAlchemyError
from sqlalchemy.orm import Session

from app.core.dependencies import get_current_user, get_db
from app.models.user import User
from app.models.category_budget import CategoryBudget
from app.models.reward_claim import RewardClaim
from app.models.savings_goal import SavingsGoal
from app.models.transaction import Transaction
from app.schemas.user import UserProfileUpdate, UserResponse

router = APIRouter(prefix="/users", tags=["users"])


class LeaderboardEntry(BaseModel):
    name: str
    xp: int


class RewardClaimRequest(BaseModel):
    action_id: str = Field(min_length=1, max_length=100)


class RewardClaimResponse(BaseModel):
    xp_awarded: int
    total_xp: int


@router.get("/leaderboard", response_model=list[LeaderboardEntry])
def get_leaderboard(current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    xp_total = func.coalesce(func.sum(RewardClaim.xp), 0)
    rows = (
        db.query(User.first_name, User.last_name, xp_total.label("xp"))
        .outerjoin(RewardClaim, RewardClaim.user_id == User.id)
        .group_by(User.id, User.first_name, User.last_name)
        .having(xp_total > 0)
        .order_by(xp_total.desc(), User.id.asc())
        .limit(50)
        .all()
    )
    return [LeaderboardEntry(name=f"{first_name} {last_name}".strip(), xp=int(xp)) for first_name, last_name, xp in rows]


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
        xp = 25
    elif action_id.startswith("check-in:"):
        today = date.today()
        if action_id != f"check-in:{today.isoformat()}":
            raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="A check-in can only be claimed for today.")
        xp = 25
    elif action_id.startswith("weekly-challenge:"):
        today = date.today()
        week_start = date.fromordinal(today.toordinal() - today.weekday())
        if action_id != f"weekly-challenge:{week_start.isoformat()}":
            raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="The weekly reward is available for the current week only.")
        xp = 80
    elif action_id == "first-goal-created":
        if not db.query(SavingsGoal.id).filter_by(user_id=current_user.id).first():
            raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Create a savings goal before claiming this reward.")
        xp = 50
    elif action_id == "first-budget-created":
        if not db.query(CategoryBudget.id).filter_by(user_id=current_user.id).first():
            raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Set a monthly limit before claiming this reward.")
        xp = 50
    elif action_id.startswith("goal-completed:"):
        try:
            goal_id = int(action_id.split(":", 1)[1])
        except ValueError as exc:
            raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="Invalid goal reward.") from exc
        goal = db.query(SavingsGoal).filter_by(id=goal_id, user_id=current_user.id).first()
        if goal is None or goal.current_amount < goal.target_amount:
            raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Complete your savings goal before claiming this reward.")
        xp = 100
    else:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="Unknown reward action.")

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
