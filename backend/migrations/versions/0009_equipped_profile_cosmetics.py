"""Persist equipped reward cosmetics on public profiles.

Revision ID: 0009_profile_cosmetics
Revises: 0008_social_groups
Create Date: 2026-12-14
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

revision: str = "0009_profile_cosmetics"
down_revision: Union[str, None] = "0008_social_groups"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("users", sa.Column("equipped_title_id", sa.String(length=40), nullable=True))
    op.add_column("users", sa.Column("equipped_profile_frame_id", sa.String(length=40), nullable=True))


def downgrade() -> None:
    op.drop_column("users", "equipped_profile_frame_id")
    op.drop_column("users", "equipped_title_id")
