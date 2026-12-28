from calendar import monthrange
from datetime import date
from decimal import Decimal

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.exc import IntegrityError, SQLAlchemyError
from sqlalchemy.orm import Session

from app.core.dependencies import get_current_user, get_db
from app.core.expense_categories import get_expense_category_group
from app.core.progress import progress_percentage
from app.models.category_budget import CategoryBudget
from app.models.savings_goal import SavingsGoal
from app.models.savings_contribution import SavingsContribution
from app.models.social import SocialGroup, SocialGroupMember
from app.models.transaction import Transaction
from app.models.user import User
from app.schemas.financial import (
    CategoryBudgetCreate,
    CategoryBudgetResponse,
    CategoryBudgetUpdate,
    GoalContribution,
    SavingsGoalCreate,
    SavingsGoalResponse,
    SavingsGoalUpdate,
    SavingsContributionResponse,
)

router = APIRouter(tags=["financial goals and budgets"])
ZERO = Decimal("0.00")


def commit_or_raise(db: Session, message: str) -> None:
    try:
        db.commit()
    except SQLAlchemyError as exc:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=message,
        ) from exc


def _goal_response(goal: SavingsGoal, db: Session) -> SavingsGoalResponse:
    target = Decimal(goal.target_amount)
    saved = Decimal(goal.current_amount)
    return SavingsGoalResponse(
        id=goal.id,
        title=goal.title,
        target_amount=target,
        current_amount=saved,
        target_date=goal.target_date,
        created_at=goal.created_at,
        progress_percentage=min(progress_percentage(saved, target), 100.0),
        contributions=[
            SavingsContributionResponse.model_validate(item)
            for item in db.query(SavingsContribution)
            .filter(SavingsContribution.goal_id == goal.id)
            .order_by(SavingsContribution.created_at.desc(), SavingsContribution.id.desc())
            .all()
        ],
    )


def _get_goal(db: Session, goal_id: int, user_id: int) -> SavingsGoal:
    goal = (
        db.query(SavingsGoal)
        .filter(SavingsGoal.id == goal_id, SavingsGoal.user_id == user_id)
        .first()
    )
    if goal is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Savings goal not found.")
    return goal


@router.get("/goals", response_model=list[SavingsGoalResponse])
def list_savings_goals(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    goals = (
        db.query(SavingsGoal)
        .filter(SavingsGoal.user_id == current_user.id)
        .order_by(SavingsGoal.created_at.desc(), SavingsGoal.id.desc())
        .all()
    )
    return [_goal_response(goal, db) for goal in goals]


@router.post(
    "/goals",
    response_model=SavingsGoalResponse,
    status_code=status.HTTP_201_CREATED,
)
def create_savings_goal(
    goal_data: SavingsGoalCreate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    goal = SavingsGoal(
        user_id=current_user.id,
        title=goal_data.title,
        target_amount=goal_data.target_amount,
        current_amount=ZERO,
        target_date=goal_data.target_date,
    )
    db.add(goal)
    commit_or_raise(db, "Could not create the savings goal.")
    db.refresh(goal)
    return _goal_response(goal, db)


@router.patch("/goals/{goal_id}", response_model=SavingsGoalResponse)
def update_savings_goal(
    goal_id: int,
    goal_data: SavingsGoalUpdate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    goal = _get_goal(db, goal_id, current_user.id)
    for field, value in goal_data.model_dump(exclude_unset=True).items():
        setattr(goal, field, value)
    commit_or_raise(db, "Could not update the savings goal.")
    db.refresh(goal)
    return _goal_response(goal, db)


@router.post("/goals/{goal_id}/contributions", response_model=SavingsGoalResponse)
def contribute_to_savings_goal(
    goal_id: int,
    contribution: GoalContribution,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    goal = _get_goal(db, goal_id, current_user.id)
    if Decimal(goal.current_amount) >= Decimal(goal.target_amount):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="This savings goal is already complete. Increase its target to keep saving toward it.",
        )
    goal.current_amount += contribution.amount
    db.add(
        SavingsContribution(
            goal_id=goal.id,
            amount=contribution.amount,
            description=contribution.description.strip() if contribution.description else None,
        )
    )
    commit_or_raise(db, "Could not record the savings contribution.")
    db.refresh(goal)
    return _goal_response(goal, db)


@router.delete("/goals/{goal_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_savings_goal(
    goal_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    goal = _get_goal(db, goal_id, current_user.id)
    db.delete(goal)
    commit_or_raise(db, "Could not delete the savings goal.")
    return None


def _current_month_range(today: date) -> tuple[date, date, str]:
    last_day = monthrange(today.year, today.month)[1]
    return today.replace(day=1), today.replace(day=last_day), today.strftime("%Y-%m")


def _budget_responses(budgets: list[CategoryBudget], db: Session, user_id: int, *, include_shared: bool = False):
    today = date.today()
    month_start, month_end, month_label = _current_month_range(today)
    month_expenses = (
        db.query(Transaction.category, Transaction.amount)
        .filter(
            Transaction.user_id == user_id,
            Transaction.type == "expense",
            Transaction.transaction_date >= month_start,
            Transaction.transaction_date <= month_end,
        )
        .all()
    )
    spent_by_group: dict[str, Decimal] = {}
    for category, amount in month_expenses:
        group = get_expense_category_group(category)
        spent_by_group[group] = spent_by_group.get(group, ZERO) + Decimal(amount)

    results = []
    for budget in budgets:
        limit = Decimal(budget.monthly_limit)
        spent = spent_by_group.get(budget.category, ZERO)
        results.append(
            CategoryBudgetResponse(
                id=budget.id,
                category=budget.category,
                monthly_limit=limit,
                spent_amount=spent,
                remaining_amount=limit - spent,
                progress_percentage=progress_percentage(spent, limit),
                month=month_label,
            )
        )
    if include_shared:
        shared_groups = (
            db.query(SocialGroup, User)
            .join(SocialGroupMember, SocialGroupMember.group_id == SocialGroup.id)
            .join(User, User.id == SocialGroup.owner_user_id)
            .filter(SocialGroupMember.user_id == user_id, SocialGroup.group_type == "spending")
            .order_by(SocialGroup.created_at.desc())
            .all()
        )
        for group, owner in shared_groups:
            member_rows = (
                db.query(User.first_name, User.last_name)
                .join(SocialGroupMember, SocialGroupMember.user_id == User.id)
                .filter(SocialGroupMember.group_id == group.id)
                .order_by(User.first_name, User.last_name)
                .all()
            )
            member_ids = [row[0] for row in db.query(SocialGroupMember.user_id).filter(SocialGroupMember.group_id == group.id).all()]
            group_expenses = db.query(Transaction.category, Transaction.amount).filter(
                Transaction.user_id.in_(member_ids),
                Transaction.type == "expense",
                Transaction.transaction_date >= month_start,
                Transaction.transaction_date <= month_end,
            ).all() if member_ids else []
            spent = sum(
                (Decimal(amount) for category, amount in group_expenses if get_expense_category_group(category) == group.category),
                ZERO,
            )
            limit = Decimal(group.target_amount)
            results.append(CategoryBudgetResponse(
                id=-group.id,
                category=group.category,
                monthly_limit=limit,
                spent_amount=spent,
                remaining_amount=limit - spent,
                progress_percentage=progress_percentage(spent, limit),
                month=month_label,
                is_shared=True,
                group_id=group.id,
                group_name=group.name,
                created_by=f"{owner.first_name} {owner.last_name}".strip(),
                member_names=[f"{first_name} {last_name}".strip() for first_name, last_name in member_rows],
            ))
    return results


@router.get("/budgets", response_model=list[CategoryBudgetResponse])
def list_category_budgets(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    budgets = (
        db.query(CategoryBudget)
        .filter(CategoryBudget.user_id == current_user.id)
        .order_by(CategoryBudget.category)
        .all()
    )
    return _budget_responses(budgets, db, current_user.id, include_shared=True)


@router.post(
    "/budgets",
    response_model=CategoryBudgetResponse,
    status_code=status.HTTP_201_CREATED,
)
def create_category_budget(
    budget_data: CategoryBudgetCreate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    existing = (
        db.query(CategoryBudget)
        .filter(
            CategoryBudget.user_id == current_user.id,
            CategoryBudget.category == budget_data.category,
        )
        .first()
    )
    if existing:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="A monthly budget already exists for this category.")

    budget = CategoryBudget(
        user_id=current_user.id,
        category=budget_data.category,
        monthly_limit=budget_data.monthly_limit,
    )
    db.add(budget)
    try:
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="A monthly budget already exists for this category.") from exc
    except SQLAlchemyError as exc:
        db.rollback()
        raise HTTPException(status_code=status.HTTP_500_INTERNAL_SERVER_ERROR, detail="Could not create the category budget.") from exc
    db.refresh(budget)
    return _budget_responses([budget], db, current_user.id)[0]


@router.put("/budgets/{budget_id}", response_model=CategoryBudgetResponse)
def update_category_budget(
    budget_id: int,
    budget_data: CategoryBudgetUpdate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    budget = (
        db.query(CategoryBudget)
        .filter(CategoryBudget.id == budget_id, CategoryBudget.user_id == current_user.id)
        .first()
    )
    if budget is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Category budget not found.")
    budget.monthly_limit = budget_data.monthly_limit
    commit_or_raise(db, "Could not update the category budget.")
    db.refresh(budget)
    return _budget_responses([budget], db, current_user.id)[0]


@router.delete("/budgets/{budget_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_category_budget(
    budget_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    budget = (
        db.query(CategoryBudget)
        .filter(CategoryBudget.id == budget_id, CategoryBudget.user_id == current_user.id)
        .first()
    )
    if budget is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Category budget not found.")
    db.delete(budget)
    commit_or_raise(db, "Could not delete the category budget.")
    return None
