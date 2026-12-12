"""Feststellungen: the GdB beside the Einstufung (ADR 065, #233)"""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB, UUID

revision = "d6y7z8a9b0c1"
down_revision = "c5x6y7z8a9b0"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "feststellungen",
        sa.Column("id", UUID(as_uuid=True), primary_key=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now()),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now()),
        sa.Column("is_deleted", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("owner_id", UUID(as_uuid=True), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("patient_id", UUID(as_uuid=True), sa.ForeignKey("patients.id"), nullable=False, index=True),
        sa.Column("gdb", sa.Integer()),
        sa.Column("valid_from", sa.String(50)),
        sa.Column("valid_until", sa.String(50)),
        sa.Column("merkzeichen", JSONB, nullable=False, server_default="[]"),
        sa.Column("impairments", JSONB, nullable=False, server_default="[]"),
        sa.Column("ausweis_valid_until", sa.String(50)),
        sa.Column("note", sa.Text()),
        sa.Column("authority", sa.String(256)),
        sa.Column("file_reference", sa.String(128)),
        sa.Column("source", sa.String(20), nullable=False, server_default="manual"),
        sa.Column("document_reference_id", UUID(as_uuid=True), sa.ForeignKey("document_references.id")),
    )


def downgrade() -> None:
    op.drop_table("feststellungen")
