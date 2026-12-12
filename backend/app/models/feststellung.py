import uuid

from sqlalchemy import ForeignKey, Integer, String, Text
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.models.base import OwnedResource


class Feststellung(OwnedResource):
    """One determination of a Patient's Grad der Behinderung by a Versorgungsamt (ADR 065).

    Beside the Einstufung, not inside it: the two share dates and an authority, not
    their content. The current GdB is the most recent Feststellung.
    """

    __tablename__ = "feststellungen"

    patient_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("patients.id"), nullable=False, index=True)
    gdb: Mapped[int | None] = mapped_column(Integer)  # 20..100 in tens, null while pending or after a refusal
    valid_from: Mapped[str | None] = mapped_column(String(50))
    valid_until: Mapped[str | None] = mapped_column(String(50))  # only when befristet; shown, never reminded
    merkzeichen: Mapped[list] = mapped_column(JSONB, nullable=False, default=list)  # codes of § 3 SchwbAwV, see services/gdb.py
    impairments: Mapped[list] = mapped_column(JSONB, nullable=False, default=list)  # Funktionsbeeinträchtigungen as printed
    ausweis_valid_until: Mapped[str | None] = mapped_column(String(50))  # the only date that raises a reminder
    note: Mapped[str | None] = mapped_column(Text)
    authority: Mapped[str | None] = mapped_column(String(256))
    file_reference: Mapped[str | None] = mapped_column(String(128))
    source: Mapped[str] = mapped_column(String(20), default="manual")  # manual | pipeline
    document_reference_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), ForeignKey("document_references.id"), nullable=True)

    patient: Mapped["Patient"] = relationship("Patient")  # noqa: F821
