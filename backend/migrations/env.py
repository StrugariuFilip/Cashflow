from logging.config import fileConfig
from pathlib import Path
import sys

from alembic import context
from dotenv import load_dotenv
from sqlalchemy import engine_from_config, pool

config = context.config

if config.config_file_name is not None:
    fileConfig(config.config_file_name)

backend_dir = Path(__file__).resolve().parents[1]
repo_dir = backend_dir.parent
sys.path.insert(0, str(backend_dir))
load_dotenv(repo_dir / "backend" / ".env")

from app.database import Base, DATABASE_URL  # noqa: E402
from app.models.transaction import Transaction  # noqa: E402,F401
from app.models.user import User  # noqa: E402,F401
from app.models.password_reset import PasswordResetToken  # noqa: E402,F401
from app.models.savings_goal import SavingsGoal  # noqa: E402,F401
from app.models.category_budget import CategoryBudget  # noqa: E402,F401
from app.models.savings_contribution import SavingsContribution  # noqa: E402,F401
from app.models.reward_claim import RewardClaim  # noqa: E402,F401
from app.models.social import Friendship, SocialGroup, SocialGroupActivity, SocialGroupInvite, SocialGroupMember  # noqa: E402,F401

target_metadata = Base.metadata
config.set_main_option("sqlalchemy.url", DATABASE_URL.replace("%", "%%"))


def run_migrations_offline() -> None:
    context.configure(
        url=DATABASE_URL,
        target_metadata=target_metadata,
        literal_binds=True,
        dialect_opts={"paramstyle": "named"},
        compare_type=True,
    )

    with context.begin_transaction():
        context.run_migrations()


def run_migrations_online() -> None:
    connectable = engine_from_config(
        config.get_section(config.config_ini_section, {}),
        prefix="sqlalchemy.",
        poolclass=pool.NullPool,
    )

    with connectable.connect() as connection:
        context.configure(
            connection=connection,
            target_metadata=target_metadata,
            compare_type=True,
        )

        with context.begin_transaction():
            context.run_migrations()

    connectable.dispose()


if context.is_offline_mode():
    run_migrations_offline()
else:
    run_migrations_online()
