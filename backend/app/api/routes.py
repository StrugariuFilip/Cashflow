import csv
from io import StringIO
from datetime import date
from fastapi import APIRouter, Depends, HTTPException, Query, Response, status
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session
from decimal import Decimal
from typing import Literal

from sqlalchemy import case, func, or_

from app.schemas.dashboard import DashboardSummary
from app.core.dependencies import get_current_user, get_db
from app.models.transaction import Transaction
from app.models.user import User
from app.schemas.transaction import (
    TransactionBulkCreate,
    TransactionCreate,
    TransactionPage,
    TransactionResponse,
    TransactionUpdate,
)

router = APIRouter()


def commit_or_raise(db: Session) -> None:
    try:
        db.commit()
    except SQLAlchemyError:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Could not save the transaction.",
        )


@router.get("/transactions", response_model=list[TransactionResponse])
def list_transactions(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return (
        db.query(Transaction)
        .filter(Transaction.user_id == current_user.id)
        .order_by(Transaction.transaction_date, Transaction.id)
        .all()
    )


@router.get("/transactions/history", response_model=TransactionPage)
def list_transaction_history(
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=10, ge=1, le=100),
    search: str | None = Query(default=None, min_length=1, max_length=100),
    transaction_type: Literal["income", "expense"] | None = Query(
        default=None,
        alias="type",
    ),
    category: str | None = Query(default=None, min_length=1, max_length=50),
    date_from: date | None = Query(default=None),
    date_to: date | None = Query(default=None),
    sort_by: Literal["date", "amount"] = Query(default="date"),
    sort_order: Literal["asc", "desc"] = Query(default="desc"),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    query = db.query(Transaction).filter(Transaction.user_id == current_user.id)
    if date_from is not None and date_to is not None and date_from > date_to:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="The start date must be on or before the end date.",
        )
    if transaction_type is not None:
        query = query.filter(Transaction.type == transaction_type)
    if category is not None:
        query = query.filter(Transaction.category == category)
    if date_from is not None:
        query = query.filter(Transaction.transaction_date >= date_from)
    if date_to is not None:
        query = query.filter(Transaction.transaction_date <= date_to)
    if search is not None:
        search_pattern = f"%{search.strip()}%"
        query = query.filter(
            or_(
                Transaction.category.ilike(search_pattern),
                Transaction.description.ilike(search_pattern),
            )
        )

    total = query.count()
    sort_column = Transaction.amount if sort_by == "amount" else Transaction.transaction_date
    sort_expression = sort_column.asc() if sort_order == "asc" else sort_column.desc()
    id_expression = Transaction.id.asc() if sort_order == "asc" else Transaction.id.desc()
    transactions = (
        query.order_by(sort_expression, id_expression)
        .offset((page - 1) * page_size)
        .limit(page_size)
        .all()
    )

    categories = [
        row[0]
        for row in (
            db.query(Transaction.category)
            .filter(Transaction.user_id == current_user.id)
            .distinct()
            .order_by(Transaction.category)
            .all()
        )
    ]

    return TransactionPage(
        items=transactions,
        categories=categories,
        total=total,
        page=page,
        page_size=page_size,
        total_pages=(total + page_size - 1) // page_size,
    )


@router.get("/transactions/export")
def export_transactions(
    search: str | None = Query(default=None, min_length=1, max_length=100),
    transaction_type: Literal["income", "expense"] | None = Query(default=None, alias="type"),
    category: str | None = Query(default=None, min_length=1, max_length=50),
    date_from: date | None = Query(default=None),
    date_to: date | None = Query(default=None),
    sort_by: Literal["date", "amount"] = Query(default="date"),
    sort_order: Literal["asc", "desc"] = Query(default="desc"),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if date_from is not None and date_to is not None and date_from > date_to:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="The start date must be on or before the end date.",
        )

    query = db.query(Transaction).filter(Transaction.user_id == current_user.id)
    if transaction_type is not None:
        query = query.filter(Transaction.type == transaction_type)
    if category is not None:
        query = query.filter(Transaction.category == category)
    if date_from is not None:
        query = query.filter(Transaction.transaction_date >= date_from)
    if date_to is not None:
        query = query.filter(Transaction.transaction_date <= date_to)
    if search is not None:
        search_pattern = f"%{search.strip()}%"
        query = query.filter(
            or_(
                Transaction.category.ilike(search_pattern),
                Transaction.description.ilike(search_pattern),
            )
        )

    sort_column = Transaction.amount if sort_by == "amount" else Transaction.transaction_date
    sort_expression = sort_column.asc() if sort_order == "asc" else sort_column.desc()
    id_expression = Transaction.id.asc() if sort_order == "asc" else Transaction.id.desc()
    transactions = query.order_by(sort_expression, id_expression).all()

    def safe_cell(value: str | Decimal | date | None) -> str:
        text_value = "" if value is None else str(value)
        if text_value.lstrip().startswith(("=", "+", "-", "@", "\t", "\r")):
            return f"'{text_value}"
        return text_value

    output = StringIO(newline="")
    writer = csv.writer(output, lineterminator="\r\n")
    writer.writerow(("type", "amount", "category", "description", "transaction_date"))
    for transaction in transactions:
        writer.writerow((
            transaction.type,
            transaction.amount,
            safe_cell(transaction.category),
            safe_cell(transaction.description),
            transaction.transaction_date,
        ))

    return Response(
        content="\ufeff" + output.getvalue(),
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": 'attachment; filename="cashflow-transactions.csv"'},
    )


@router.get(
    "/transactions/{transaction_id}",
    response_model=TransactionResponse,
)
def get_transaction(
    transaction_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    transaction = (
        db.query(Transaction)
        .filter(
            Transaction.id == transaction_id,
            Transaction.user_id == current_user.id,
        )
        .first()
    )

    if transaction is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Transaction not found.",
        )

    return transaction


@router.post(
    "/transactions",
    status_code=status.HTTP_201_CREATED,
    response_model=TransactionResponse,
)
def create_transaction(
    transaction_data: TransactionCreate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    db_transaction = Transaction(
        **transaction_data.model_dump(),
        user_id=current_user.id,
    )
    db.add(db_transaction)
    commit_or_raise(db)
    db.refresh(db_transaction)
    return db_transaction


@router.post(
    "/transactions/import",
    status_code=status.HTTP_201_CREATED,
    response_model=list[TransactionResponse],
)
def import_transactions(
    import_data: TransactionBulkCreate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    imported = [
        Transaction(**transaction.model_dump(), user_id=current_user.id)
        for transaction in import_data.transactions
    ]
    db.add_all(imported)
    commit_or_raise(db)
    for transaction in imported:
        db.refresh(transaction)
    return imported


@router.delete(
    "/transactions/{transaction_id}",
    status_code=status.HTTP_204_NO_CONTENT,
)
def delete_transaction(
    transaction_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    transaction = (
        db.query(Transaction)
        .filter(
            Transaction.id == transaction_id,
            Transaction.user_id == current_user.id,
        )
        .first()
    )

    if transaction is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Transaction not found.",
        )

    db.delete(transaction)
    commit_or_raise(db)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.put(
    "/transactions/{transaction_id}",
    response_model=TransactionResponse,
)
def update_transaction(
    transaction_id: int,
    transaction_data: TransactionCreate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    transaction = (
        db.query(Transaction)
        .filter(
            Transaction.id == transaction_id,
            Transaction.user_id == current_user.id,
        )
        .first()
    )

    if transaction is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Transaction not found.",
        )

    for field, value in transaction_data.model_dump().items():
        setattr(transaction, field, value)

    commit_or_raise(db)
    db.refresh(transaction)
    return transaction


@router.patch(
    "/transactions/{transaction_id}",
    response_model=TransactionResponse,
)
def patch_transaction(
    transaction_id: int,
    transaction_data: TransactionUpdate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    transaction = (
        db.query(Transaction)
        .filter(
            Transaction.id == transaction_id,
            Transaction.user_id == current_user.id,
        )
        .first()
    )

    if transaction is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Transaction not found.",
        )

    changes = transaction_data.model_dump(exclude_unset=True)
    for field, value in changes.items():
        setattr(transaction, field, value)

    commit_or_raise(db)
    db.refresh(transaction)
    return transaction

@router.get("/dashboard/summary", response_model=DashboardSummary)
def get_dashboard_summary(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    total_income = (
        db.query(func.coalesce(func.sum(Transaction.amount), 0))
        .filter(
            Transaction.user_id == current_user.id,
            Transaction.type == "income",
        )
        .scalar()
    )

    total_expenses = (
        db.query(func.coalesce(func.sum(Transaction.amount), 0))
        .filter(
            Transaction.user_id == current_user.id,
            Transaction.type == "expense",
        )
        .scalar()
    )

    total_income = Decimal(str(total_income))
    total_expenses = Decimal(str(total_expenses))

    return DashboardSummary(
        total_income=total_income,
        total_expenses=total_expenses,
        balance=total_income - total_expenses,
    )
