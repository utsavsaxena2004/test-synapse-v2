"""v2.1 product features: public sharing, owner scoping, and dossier chat messages

Revision ID: 0002_v21_product_features
Revises: 0001_initial_schema
Create Date: 2026-12-22
"""
from collections.abc import Sequence

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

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
    op.add_column(
        "research_jobs",
        sa.Column("owner_id", sa.String(128), nullable=True),
    )
    op.create_index("ix_research_jobs_owner_id", "research_jobs", ["owner_id"])

    op.create_table(
        "job_chat_messages",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column(
            "job_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("research_jobs.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("role", sa.String(16), nullable=False),
        sa.Column("content", sa.Text(), nullable=False),
        sa.Column(
            "citations_json",
            postgresql.JSONB(),
            nullable=False,
            server_default="[]",
        ),
        sa.Column(
            "grounded",
            sa.Boolean(),
            nullable=False,
            server_default=sa.true(),
        ),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.func.now(),
            nullable=False,
        ),
    )
    op.create_index(
        "ix_job_chat_messages_job_created",
        "job_chat_messages",
        ["job_id", "created_at"],
    )


def downgrade() -> None:
    op.drop_index("ix_job_chat_messages_job_created", table_name="job_chat_messages")
    op.drop_table("job_chat_messages")
    op.drop_index("ix_research_jobs_owner_id", table_name="research_jobs")
    op.drop_column("research_jobs", "owner_id")
    op.drop_column("research_jobs", "is_public")
