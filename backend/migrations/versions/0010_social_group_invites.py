"""Add accept/decline invitations for shared groups."""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

revision: str = "0010_social_group_invites"
down_revision: Union[str, None] = "0009_profile_cosmetics"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "social_group_invites",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("group_id", sa.Integer(), nullable=False),
        sa.Column("invited_user_id", sa.Integer(), nullable=False),
        sa.Column("invited_by_user_id", sa.Integer(), nullable=False),
        sa.Column("status", sa.String(length=12), server_default="pending", nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.CheckConstraint("status IN ('pending', 'accepted', 'declined')", name="ck_social_group_invites_status"),
        sa.ForeignKeyConstraint(["group_id"], ["social_groups.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["invited_user_id"], ["users.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["invited_by_user_id"], ["users.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("group_id", "invited_user_id", name="uq_social_group_invites_group_user"),
    )
    op.create_index("ix_social_group_invites_group_id", "social_group_invites", ["group_id"])
    op.create_index("ix_social_group_invites_invited_user_id", "social_group_invites", ["invited_user_id"])
    op.create_index("ix_social_group_invites_invited_by_user_id", "social_group_invites", ["invited_by_user_id"])


def downgrade() -> None:
    op.drop_index("ix_social_group_invites_invited_by_user_id", table_name="social_group_invites")
    op.drop_index("ix_social_group_invites_invited_user_id", table_name="social_group_invites")
    op.drop_index("ix_social_group_invites_group_id", table_name="social_group_invites")
    op.drop_table("social_group_invites")
