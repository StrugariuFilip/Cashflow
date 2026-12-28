from datetime import date, datetime, time
from datetime import datetime, timezone
from decimal import Decimal

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import case, func, or_
from sqlalchemy.exc import IntegrityError, SQLAlchemyError
from sqlalchemy.orm import Session

from app.core.dependencies import get_current_user, get_db
from app.models.reward_claim import RewardClaim
from app.models.savings_contribution import SavingsContribution
from app.models.savings_goal import SavingsGoal
from app.models.social import Friendship, SocialGroup, SocialGroupActivity, SocialGroupInvite, SocialGroupMember
from app.models.transaction import Transaction
from app.models.user import User
from app.core.expense_categories import get_expense_category_group
from app.core.progress import progress_percentage
from app.schemas.social import (
    FriendProfileResponse,
    FriendRequestCreate,
    FriendRequestResponse,
    FriendResponse,
    FriendSearchResponse,
    SocialGroupActivityCreate,
    SocialGroupActivityResponse,
    SocialGroupCreate,
    SocialGroupDetailResponse,
    SocialGroupInviteCreate,
    SocialGroupInviteResponse,
    SocialGroupInviteStatusResponse,
    SocialGroupMemberResponse,
    SocialGroupResponse,
)

router = APIRouter(prefix="/social", tags=["friends and shared groups"])


def _is_friend(db: Session, user_id: int, other_user_id: int) -> bool:
    return db.query(Friendship.id).filter(
        Friendship.status == "accepted",
        or_(
            (Friendship.requester_user_id == user_id) & (Friendship.addressee_user_id == other_user_id),
            (Friendship.requester_user_id == other_user_id) & (Friendship.addressee_user_id == user_id),
        ),
    ).first() is not None


@router.get("/friends/search", response_model=list[FriendSearchResponse])
def search_users(
    q: str = Query(min_length=2, max_length=80),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    query = q.strip()
    if len(query) < 2:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="Enter at least two characters to search.")
    search = f"%{query}%"
    users = db.query(User).filter(
        User.id != current_user.id,
        or_(User.first_name.ilike(search), User.last_name.ilike(search), func.concat(User.first_name, " ", User.last_name).ilike(search)),
    ).order_by(
        case(
            (User.first_name.ilike(f"{query}%"), 0),
            (User.last_name.ilike(f"{query}%"), 0),
            (func.concat(User.first_name, " ", User.last_name).ilike(f"{query}%"), 0),
            else_=1,
        ),
        User.first_name,
        User.last_name,
    ).limit(12).all()
    if not users:
        return []

    user_ids = [user.id for user in users]
    relations = db.query(Friendship).filter(
        or_(
            (Friendship.requester_user_id == current_user.id) & (Friendship.addressee_user_id.in_(user_ids)),
            (Friendship.addressee_user_id == current_user.id) & (Friendship.requester_user_id.in_(user_ids)),
        ),
    ).all()
    relation_by_user: dict[int, str] = {}
    for relation in relations:
        other_id = relation.addressee_user_id if relation.requester_user_id == current_user.id else relation.requester_user_id
        if relation.status == "accepted":
            relation_by_user[other_id] = "friends"
        elif relation.requester_user_id == current_user.id:
            relation_by_user[other_id] = "outgoing"
        else:
            relation_by_user[other_id] = "incoming"

    return [
        FriendSearchResponse(
            user_id=user.id,
            name=f"{user.first_name} {user.last_name}".strip(),
            relationship=relation_by_user.get(user.id, "none"),
            avatar_data=user.avatar_data,
            equipped_title_id=user.equipped_title_id,
            equipped_profile_frame_id=user.equipped_profile_frame_id,
        )
        for user in users
    ]


@router.get("/requests", response_model=list[FriendRequestResponse])
def incoming_friend_requests(current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    rows = (
        db.query(Friendship, User)
        .join(User, User.id == Friendship.requester_user_id)
        .filter(Friendship.addressee_user_id == current_user.id, Friendship.status == "pending")
        .order_by(Friendship.created_at.desc())
        .all()
    )
    return [
        FriendRequestResponse(id=friendship.id, user_id=user.id, name=f"{user.first_name} {user.last_name}".strip(), created_at=friendship.created_at)
        for friendship, user in rows
    ]


@router.post("/requests", response_model=FriendRequestResponse, status_code=status.HTTP_201_CREATED)
def send_friend_request(
    payload: FriendRequestCreate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if payload.user_id == current_user.id:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="You cannot add yourself as a friend.")
    target = db.query(User).filter(User.id == payload.user_id).first()
    if target is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User not found.")

    existing = db.query(Friendship).filter(or_(
        (Friendship.requester_user_id == current_user.id) & (Friendship.addressee_user_id == target.id),
        (Friendship.requester_user_id == target.id) & (Friendship.addressee_user_id == current_user.id),
    )).first()
    if existing is not None:
        if existing.status == "pending" and existing.addressee_user_id == current_user.id:
            raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="This user already sent you a request. Accept it from incoming requests.")
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="A request or friendship already exists.")

    friendship = Friendship(requester_user_id=current_user.id, addressee_user_id=target.id, status="pending")
    db.add(friendship)
    try:
        db.commit()
        db.refresh(friendship)
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="A request or friendship already exists.") from exc
    except SQLAlchemyError as exc:
        db.rollback()
        raise HTTPException(status_code=status.HTTP_500_INTERNAL_SERVER_ERROR, detail="Could not send the friend request.") from exc
    return FriendRequestResponse(id=friendship.id, user_id=target.id, name=f"{target.first_name} {target.last_name}".strip(), created_at=friendship.created_at)


@router.post("/requests/{request_id}/accept", status_code=status.HTTP_204_NO_CONTENT)
def accept_friend_request(request_id: int, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    friendship = db.query(Friendship).filter_by(
        id=request_id,
        addressee_user_id=current_user.id,
        status="pending",
    ).first()
    if friendship is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Friend request not found.")
    try:
        duplicate_request = db.query(Friendship).filter(
            Friendship.requester_user_id == current_user.id,
            Friendship.addressee_user_id == friendship.requester_user_id,
            Friendship.status == "pending",
        ).first()
        if duplicate_request is not None:
            db.delete(duplicate_request)
        friendship.status = "accepted"
        db.commit()
    except SQLAlchemyError as exc:
        db.rollback()
        raise HTTPException(status_code=status.HTTP_500_INTERNAL_SERVER_ERROR, detail="Could not accept this friend request.") from exc
    return None


@router.delete("/requests/{request_id}", status_code=status.HTTP_204_NO_CONTENT)
def remove_friend_request(request_id: int, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    friendship = db.query(Friendship).filter(
        Friendship.id == request_id,
        Friendship.status == "pending",
        or_(Friendship.requester_user_id == current_user.id, Friendship.addressee_user_id == current_user.id),
    ).first()
    if friendship is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Friend request not found.")
    db.delete(friendship)
    db.commit()
    return None


@router.get("/friends", response_model=list[FriendResponse])
def list_friends(current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    rows = (
        db.query(Friendship, User)
        .join(User, User.id == case(
            (Friendship.requester_user_id == current_user.id, Friendship.addressee_user_id),
            else_=Friendship.requester_user_id,
        ))
        .filter(
            Friendship.status == "accepted",
            or_(Friendship.requester_user_id == current_user.id, Friendship.addressee_user_id == current_user.id),
        )
        .order_by(User.first_name, User.last_name)
        .all()
    )
    return [
        FriendResponse(
            user_id=user.id,
            first_name=user.first_name,
            last_name=user.last_name,
            avatar_data=user.avatar_data,
            since=friendship.created_at,
            equipped_title_id=user.equipped_title_id,
            equipped_profile_frame_id=user.equipped_profile_frame_id,
        )
        for friendship, user in rows
    ]


@router.delete("/friends/{friend_id}", status_code=status.HTTP_204_NO_CONTENT)
def remove_friend(friend_id: int, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    friendship = db.query(Friendship).filter(
        Friendship.status == "accepted",
        or_(
            (Friendship.requester_user_id == current_user.id) & (Friendship.addressee_user_id == friend_id),
            (Friendship.requester_user_id == friend_id) & (Friendship.addressee_user_id == current_user.id),
        ),
    ).first()
    if friendship is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Friend not found.")
    db.delete(friendship)
    db.commit()
    return None


@router.get("/friends/{friend_id}/profile", response_model=FriendProfileResponse)
def get_friend_profile(friend_id: int, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    if current_user.id != friend_id and not _is_friend(db, current_user.id, friend_id):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="You can only view profiles of accepted friends.")
    user = db.query(User).filter(User.id == friend_id).first()
    if user is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User not found.")
    total_xp = db.query(func.coalesce(func.sum(RewardClaim.xp), 0)).filter(RewardClaim.user_id == friend_id).scalar() or 0
    transaction_count = db.query(func.count(Transaction.id)).filter(Transaction.user_id == friend_id).scalar() or 0
    total_spending = db.query(func.coalesce(func.sum(Transaction.amount), 0)).filter(
        Transaction.user_id == friend_id,
        Transaction.type == "expense",
    ).scalar() or Decimal("0.00")
    total_savings = db.query(func.coalesce(func.sum(SavingsContribution.amount), 0)).join(
        SavingsGoal, SavingsGoal.id == SavingsContribution.goal_id,
    ).filter(SavingsGoal.user_id == friend_id).scalar() or Decimal("0.00")
    savings_entry_count = db.query(func.count(SavingsContribution.id)).join(
        SavingsGoal, SavingsGoal.id == SavingsContribution.goal_id,
    ).filter(SavingsGoal.user_id == friend_id).scalar() or 0
    return FriendProfileResponse(
        user_id=user.id,
        first_name=user.first_name,
        last_name=user.last_name,
        avatar_data=user.avatar_data,
        total_xp=int(total_xp),
        transaction_count=int(transaction_count),
        savings_entry_count=int(savings_entry_count),
        total_savings=Decimal(total_savings),
        total_spending=Decimal(total_spending),
        equipped_title_id=user.equipped_title_id,
        equipped_profile_frame_id=user.equipped_profile_frame_id,
    )


def _require_group_member(db: Session, group_id: int, user_id: int) -> SocialGroup:
    group = db.query(SocialGroup).join(SocialGroupMember, SocialGroupMember.group_id == SocialGroup.id).filter(
        SocialGroup.id == group_id,
        SocialGroupMember.user_id == user_id,
    ).first()
    if group is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Group not found.")
    return group


def _group_response(group: SocialGroup, db: Session, *, detail: bool = False):
    members = (
        db.query(SocialGroupMember, User)
        .join(User, User.id == SocialGroupMember.user_id)
        .filter(SocialGroupMember.group_id == group.id)
        .order_by(SocialGroupMember.role.desc(), User.first_name, User.last_name)
        .all()
    )
    saved_by_user = {user_id: Decimal(total) for user_id, total in db.query(
        SocialGroupActivity.user_id, func.sum(SocialGroupActivity.amount),
    ).filter(
        SocialGroupActivity.group_id == group.id,
        SocialGroupActivity.activity_type == "contribution",
    ).group_by(SocialGroupActivity.user_id).all()}
    contributions = sum(saved_by_user.values(), Decimal("0.00"))
    member_ids = [member.user_id for member, _ in members]
    spend_rows = db.query(Transaction.user_id, Transaction.category, Transaction.amount).filter(
        Transaction.user_id.in_(member_ids),
        Transaction.type == "expense",
        Transaction.transaction_date >= date.today().replace(day=1),
        Transaction.transaction_date <= date.today(),
    ).all() if group.group_type == "spending" and member_ids else []
    spent_by_user: dict[int, Decimal] = {}
    for user_id, row_category, row_amount in spend_rows:
        if get_expense_category_group(row_category) == group.category:
            spent_by_user[user_id] = spent_by_user.get(user_id, Decimal("0.00")) + Decimal(row_amount)
    spending = sum(spent_by_user.values(), Decimal("0.00"))
    amount_by_user = saved_by_user if group.group_type == "savings" else spent_by_user
    former_ids = sorted(saved_by_user.keys() - set(member_ids))
    former_users = {user.id: user for user in db.query(User).filter(User.id.in_(former_ids)).all()} if former_ids else {}
    target = Decimal(group.target_amount)
    progress = progress_percentage(contributions if group.group_type == "savings" else spending, target)
    response = SocialGroupResponse(
        id=group.id,
        name=group.name,
        description=group.description,
        group_type=group.group_type,
        target_amount=target,
        category=group.category,
        total_contributed=Decimal(contributions),
        current_period_spending=Decimal(spending),
        progress_percentage=min(progress, 100.0),
        members=[
            SocialGroupMemberResponse(
                user_id=user.id,
                first_name=user.first_name,
                last_name=user.last_name,
                avatar_data=user.avatar_data,
                role=member.role,
                equipped_title_id=user.equipped_title_id,
                equipped_profile_frame_id=user.equipped_profile_frame_id,
                contributed_amount=amount_by_user.get(user.id, Decimal("0.00")),
            )
            for member, user in members
        ],
        former_members=[
            SocialGroupMemberResponse(
                user_id=user_id,
                first_name=user.first_name if user else "Deleted",
                last_name=user.last_name if user else "account",
                avatar_data=user.avatar_data if user else None,
                role="former",
                equipped_title_id=user.equipped_title_id if user else None,
                equipped_profile_frame_id=user.equipped_profile_frame_id if user else None,
                contributed_amount=saved_by_user[user_id],
            )
            for user_id, user in ((former_id, former_users.get(former_id)) for former_id in former_ids)
        ],
        created_at=group.created_at,
    )
    if not detail:
        return response
    if group.group_type == "spending":
        expense_rows = (db.query(Transaction, User)
            .join(User, User.id == Transaction.user_id)
            .filter(Transaction.user_id.in_(member_ids), Transaction.type == "expense",
                    Transaction.transaction_date >= date.today().replace(day=1),
                    Transaction.transaction_date <= date.today())
            .order_by(Transaction.transaction_date.desc(), Transaction.id.desc()).all()) if member_ids else []
        activities = [SocialGroupActivityResponse(
            id=transaction.id, user_id=user.id, name=f"{user.first_name} {user.last_name}".strip(),
            activity_type="spending", amount=transaction.amount,
            description=transaction.description or transaction.category,
            created_at=datetime.combine(transaction.transaction_date, time.min),
            avatar_data=user.avatar_data,
            equipped_profile_frame_id=user.equipped_profile_frame_id,
            equipped_title_id=user.equipped_title_id,
        ) for transaction, user in expense_rows
          if get_expense_category_group(transaction.category) == group.category][:50]
    else:
        activity_rows = (
        db.query(SocialGroupActivity, User)
        .join(User, User.id == SocialGroupActivity.user_id)
        .filter(SocialGroupActivity.group_id == group.id)
        .order_by(SocialGroupActivity.created_at.desc(), SocialGroupActivity.id.desc())
        .limit(50)
        .all()
        )
        activities = [SocialGroupActivityResponse(
            id=activity.id, user_id=user.id, name=f"{user.first_name} {user.last_name}".strip(),
            activity_type=activity.activity_type, amount=activity.amount,
            description=activity.description, created_at=activity.created_at,
            avatar_data=user.avatar_data,
            equipped_profile_frame_id=user.equipped_profile_frame_id,
            equipped_title_id=user.equipped_title_id,
        ) for activity, user in activity_rows]
    return SocialGroupDetailResponse(
        **response.model_dump(),
        activities=activities,
    )


@router.get("/groups", response_model=list[SocialGroupResponse])
def list_groups(current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    groups = (
        db.query(SocialGroup)
        .join(SocialGroupMember, SocialGroupMember.group_id == SocialGroup.id)
        .filter(SocialGroupMember.user_id == current_user.id)
        .order_by(SocialGroup.created_at.desc())
        .all()
    )
    return [_group_response(group, db) for group in groups]


@router.post("/groups", response_model=SocialGroupDetailResponse, status_code=status.HTTP_201_CREATED)
def create_group(payload: SocialGroupCreate, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    member_ids = list(dict.fromkeys(user_id for user_id in payload.member_ids if user_id != current_user.id))
    for friend_id in member_ids:
        if not _is_friend(db, current_user.id, friend_id):
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="You can only invite accepted friends to a group.")
    group = SocialGroup(
        owner_user_id=current_user.id,
        name=payload.name,
        description=payload.description or None,
        group_type=payload.group_type,
        target_amount=payload.target_amount,
        category=payload.category or None,
    )
    db.add(group)
    try:
        db.flush()
        db.add(SocialGroupMember(group_id=group.id, user_id=current_user.id, role="owner"))
        db.add_all(SocialGroupInvite(group_id=group.id, invited_user_id=friend_id, invited_by_user_id=current_user.id) for friend_id in member_ids)
        db.commit()
        db.refresh(group)
    except SQLAlchemyError as exc:
        db.rollback()
        raise HTTPException(status_code=status.HTTP_500_INTERNAL_SERVER_ERROR, detail="Could not create the group.") from exc
    return _group_response(group, db, detail=True)


@router.get("/group-invites", response_model=list[SocialGroupInviteResponse])
def incoming_group_invites(current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    rows = (
        db.query(SocialGroupInvite, SocialGroup, User)
        .join(SocialGroup, SocialGroup.id == SocialGroupInvite.group_id)
        .join(User, User.id == SocialGroupInvite.invited_by_user_id)
        .filter(SocialGroupInvite.invited_user_id == current_user.id, SocialGroupInvite.status == "pending")
        .order_by(SocialGroupInvite.created_at.desc())
        .all()
    )
    return [
        SocialGroupInviteResponse(
            id=invite.id,
            group_id=group.id,
            group_name=group.name,
            group_type=group.group_type,
            category=group.category,
            target_amount=group.target_amount,
            inviter_name=f"{inviter.first_name} {inviter.last_name}".strip(),
            created_at=invite.created_at,
        )
        for invite, group, inviter in rows
    ]


@router.get("/group-invites/sent", response_model=list[SocialGroupInviteStatusResponse])
def sent_group_invites(current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    rows = (
        db.query(SocialGroupInvite, SocialGroup, User)
        .join(SocialGroup, SocialGroup.id == SocialGroupInvite.group_id)
        .join(User, User.id == SocialGroupInvite.invited_user_id)
        .filter(SocialGroupInvite.invited_by_user_id == current_user.id)
        .order_by(SocialGroupInvite.created_at.desc())
        .all()
    )
    return [
        SocialGroupInviteStatusResponse(
            id=invite.id,
            group_id=group.id,
            group_name=group.name,
            group_type=group.group_type,
            invited_user_id=invitee.id,
            invitee_name=f"{invitee.first_name} {invitee.last_name}".strip(),
            status=invite.status,
            created_at=invite.created_at,
        )
        for invite, group, invitee in rows
    ]


@router.get("/groups/{group_id}/invites", response_model=list[SocialGroupInviteStatusResponse])
def group_invite_statuses(group_id: int, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    group = _require_group_member(db, group_id, current_user.id)
    rows = (
        db.query(SocialGroupInvite, User)
        .join(User, User.id == SocialGroupInvite.invited_user_id)
        .filter(
            SocialGroupInvite.group_id == group.id,
            SocialGroupInvite.status == "pending",
        )
        .order_by(SocialGroupInvite.created_at.desc())
        .all()
    )
    return [
        SocialGroupInviteStatusResponse(
            id=invite.id,
            group_id=group.id,
            group_name=group.name,
            group_type=group.group_type,
            invited_user_id=invitee.id,
            invitee_name=f"{invitee.first_name} {invitee.last_name}".strip(),
            status=invite.status,
            created_at=invite.created_at,
        )
        for invite, invitee in rows
    ]


@router.post("/groups/{group_id}/invites", status_code=status.HTTP_201_CREATED)
def invite_friends_to_existing_group(
    group_id: int,
    payload: SocialGroupInviteCreate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    group = _require_group_member(db, group_id, current_user.id)
    user_ids = list(dict.fromkeys(user_id for user_id in payload.user_ids if user_id != current_user.id))
    if not user_ids:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Choose at least one friend to invite.")
    for friend_id in user_ids:
        if not _is_friend(db, current_user.id, friend_id):
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="You can only invite accepted friends to a group.")

    existing_members = {
        row[0] for row in db.query(SocialGroupMember.user_id).filter(
            SocialGroupMember.group_id == group.id,
            SocialGroupMember.user_id.in_(user_ids),
        ).all()
    }
    existing_invites = {
        invite.invited_user_id: invite
        for invite in db.query(SocialGroupInvite).filter(
            SocialGroupInvite.group_id == group.id,
            SocialGroupInvite.invited_user_id.in_(user_ids),
        ).all()
    }
    sent = 0
    for friend_id in user_ids:
        if friend_id in existing_members:
            continue
        existing_invite = existing_invites.get(friend_id)
        if existing_invite is None:
            db.add(SocialGroupInvite(group_id=group.id, invited_user_id=friend_id, invited_by_user_id=current_user.id))
            sent += 1
        elif existing_invite.status == "declined":
            existing_invite.status = "pending"
            existing_invite.invited_by_user_id = current_user.id
            existing_invite.created_at = datetime.now(timezone.utc)
            sent += 1
    try:
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="An invitation was sent at the same time. Refresh the group and try again.") from exc
    except SQLAlchemyError as exc:
        db.rollback()
        raise HTTPException(status_code=status.HTTP_500_INTERNAL_SERVER_ERROR, detail="Could not send group invitations.") from exc
    return {"invites_sent": sent}


@router.post("/group-invites/{invite_id}/accept", status_code=status.HTTP_204_NO_CONTENT)
def accept_group_invite(invite_id: int, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    invite = db.query(SocialGroupInvite).filter_by(
        id=invite_id,
        invited_user_id=current_user.id,
        status="pending",
    ).first()
    if invite is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Group invitation not found.")
    db.add(SocialGroupMember(group_id=invite.group_id, user_id=current_user.id, role="member"))
    invite.status = "accepted"
    try:
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="You are already a member of this group.") from exc
    except SQLAlchemyError as exc:
        db.rollback()
        raise HTTPException(status_code=status.HTTP_500_INTERNAL_SERVER_ERROR, detail="Could not accept this group invitation.") from exc
    return None


@router.delete("/group-invites/{invite_id}", status_code=status.HTTP_204_NO_CONTENT)
def decline_group_invite(invite_id: int, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    invite = db.query(SocialGroupInvite).filter_by(
        id=invite_id,
        invited_user_id=current_user.id,
        status="pending",
    ).first()
    if invite is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Group invitation not found.")
    invite.status = "declined"
    db.commit()
    return None


@router.get("/groups/{group_id}", response_model=SocialGroupDetailResponse)
def get_group(group_id: int, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    group = _require_group_member(db, group_id, current_user.id)
    return _group_response(group, db, detail=True)


@router.delete("/groups/{group_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_group(group_id: int, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    group = _require_group_member(db, group_id, current_user.id)
    if group.owner_user_id != current_user.id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Only the group creator can delete this group.")
    db.delete(group)
    db.commit()
    return None


@router.delete("/groups/{group_id}/leave", status_code=status.HTTP_204_NO_CONTENT)
def leave_group(group_id: int, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    group = _require_group_member(db, group_id, current_user.id)
    if group.owner_user_id == current_user.id:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="The group creator must delete the group instead of leaving it.")
    membership = db.query(SocialGroupMember).filter_by(group_id=group.id, user_id=current_user.id).first()
    if membership is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Group membership not found.")
    db.delete(membership)
    db.commit()
    return None


@router.post("/groups/{group_id}/activities", response_model=SocialGroupDetailResponse)
def add_group_activity(
    group_id: int,
    payload: SocialGroupActivityCreate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    group = _require_group_member(db, group_id, current_user.id)
    if group.group_type != "savings":
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Shared spending is tracked automatically from members’ expense transactions.")
    total_contributed = db.query(func.coalesce(func.sum(SocialGroupActivity.amount), 0)).filter(
        SocialGroupActivity.group_id == group.id,
        SocialGroupActivity.activity_type == "contribution",
    ).scalar() or Decimal("0.00")
    if Decimal(total_contributed) >= Decimal(group.target_amount):
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="This shared savings goal is already complete.")
    activity_type = "contribution"
    db.add(SocialGroupActivity(
        group_id=group.id,
        user_id=current_user.id,
        activity_type=activity_type,
        amount=payload.amount,
        description=payload.description or None,
    ))
    try:
        db.commit()
    except SQLAlchemyError as exc:
        db.rollback()
        raise HTTPException(status_code=status.HTTP_500_INTERNAL_SERVER_ERROR, detail="Could not save this group activity.") from exc
    db.refresh(group)
    return _group_response(group, db, detail=True)
