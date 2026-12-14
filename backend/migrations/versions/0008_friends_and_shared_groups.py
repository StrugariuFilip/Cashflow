"""Add friend relationships and shared savings/spending groups.

Revision ID: 0008_social_groups
Revises: 0007_rewards_leaderboard
Create Date: 2026-12-14
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

revision: str = "0008_social_groups"
down_revision: Union[str, None] = "0007_rewards_leaderboard"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "friendships",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("requester_user_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("addressee_user_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("status", sa.String(length=12), server_default="pending", nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.CheckConstraint("requester_user_id <> addressee_user_id", name="ck_friendships_distinct_users"),
        sa.CheckConstraint("status IN ('pending', 'accepted', 'declined')", name="ck_friendships_status"),
        sa.UniqueConstraint("requester_user_id", "addressee_user_id", name="uq_friendships_pair"),
    )
    op.create_index("ix_friendships_requester_user_id", "friendships", ["requester_user_id"])
    op.create_index("ix_friendships_addressee_user_id", "friendships", ["addressee_user_id"])

    op.create_table(
        "social_groups",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("owner_user_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("name", sa.String(length=80), nullable=False),
        sa.Column("description", sa.String(length=240), nullable=True),
        sa.Column("group_type", sa.String(length=12), nullable=False),
        sa.Column("target_amount", sa.Numeric(12, 2), nullable=False),
        sa.Column("category", sa.String(length=50), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.CheckConstraint("group_type IN ('savings', 'spending')", name="ck_social_groups_type"),
        sa.CheckConstraint("target_amount > 0", name="ck_social_groups_target_positive"),
    )
    op.create_index("ix_social_groups_owner_user_id", "social_groups", ["owner_user_id"])

    op.create_table(
        "social_group_members",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("group_id", sa.Integer(), sa.ForeignKey("social_groups.id", ondelete="CASCADE"), nullable=False),
        sa.Column("user_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("role", sa.String(length=12), server_default="member", nullable=False),
        sa.Column("joined_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.CheckConstraint("role IN ('owner', 'member')", name="ck_social_group_members_role"),
        sa.UniqueConstraint("group_id", "user_id", name="uq_social_group_members_group_user"),
    )
    op.create_index("ix_social_group_members_group_id", "social_group_members", ["group_id"])
    op.create_index("ix_social_group_members_user_id", "social_group_members", ["user_id"])

    op.create_table(
        "social_group_activities",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("group_id", sa.Integer(), sa.ForeignKey("social_groups.id", ondelete="CASCADE"), nullable=False),
        sa.Column("user_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("activity_type", sa.String(length=12), nullable=False),
        sa.Column("amount", sa.Numeric(12, 2), nullable=False),
        sa.Column("description", sa.Text(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.CheckConstraint("activity_type IN ('contribution', 'spending')", name="ck_social_group_activities_type"),
        sa.CheckConstraint("amount > 0", name="ck_social_group_activities_amount_positive"),
    )
    op.create_index("ix_social_group_activities_group_id", "social_group_activities", ["group_id"])
    op.create_index("ix_social_group_activities_user_id", "social_group_activities", ["user_id"])
    op.create_index("ix_social_group_activities_created_at", "social_group_activities", ["created_at"])


def downgrade() -> None:
    op.drop_index("ix_social_group_activities_created_at", table_name="social_group_activities")
    op.drop_index("ix_social_group_activities_user_id", table_name="social_group_activities")
    op.drop_index("ix_social_group_activities_group_id", table_name="social_group_activities")
    op.drop_table("social_group_activities")
    op.drop_index("ix_social_group_members_user_id", table_name="social_group_members")
    op.drop_index("ix_social_group_members_group_id", table_name="social_group_members")
    op.drop_table("social_group_members")
    op.drop_index("ix_social_groups_owner_user_id", table_name="social_groups")
    op.drop_table("social_groups")
    op.drop_index("ix_friendships_addressee_user_id", table_name="friendships")
    op.drop_index("ix_friendships_requester_user_id", table_name="friendships")
    op.drop_table("friendships")
