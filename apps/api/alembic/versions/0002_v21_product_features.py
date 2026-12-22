"""v2.1 product features: public sharing column

Revision ID: 0002_v21_product_features
Revises: 0001_initial_schema
Create Date: 2026-12-22
"""
from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0002_v21_product_features"
down_revision: str | Sequence[str] | None = "0001_initial_schema"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "research_jobs",
        sa.Column(
            "is_public",
            sa.Boolean(),
            nullable=False,
            server_default=sa.false(),
        ),
    )


def downgrade() -> None:
    op.drop_column("research_jobs", "is_public")
