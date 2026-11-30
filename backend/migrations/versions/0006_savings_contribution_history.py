"""Add descriptions and history for savings contributions.

Revision ID: 0006_savings_history
Revises: 0005_savings_goals_and_budgets
Create Date: 2026-11-30
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

revision: str = "0006_savings_history"
down_revision: Union[str, None] = "0005_savings_goals_and_budgets"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "savings_contributions",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("goal_id", sa.Integer(), nullable=False),
        sa.Column("amount", sa.Numeric(12, 2), nullable=False),
        sa.Column("description", sa.String(length=240), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.CheckConstraint("amount > 0", name="ck_savings_contributions_amount_positive"),
        sa.ForeignKeyConstraint(["goal_id"], ["savings_goals.id"], ondelete="CASCADE"),
    )
    op.create_index("ix_savings_contributions_goal_id", "savings_contributions", ["goal_id"])
    op.execute(
        sa.text(
            "INSERT INTO savings_contributions (goal_id, amount, description, created_at) "
            "SELECT id, current_amount, "
            "'Balance saved before contribution history was enabled', CURRENT_TIMESTAMP "
            "FROM savings_goals WHERE current_amount > 0"
        )
    )


def downgrade() -> None:
    op.drop_index("ix_savings_contributions_goal_id", table_name="savings_contributions")
    op.drop_table("savings_contributions")
