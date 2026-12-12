import uuid
from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field, field_validator

from app.schemas.common import OrmBase

Merkzeichen = Literal["G", "aG", "H", "B", "Bl", "Gl", "TBl", "RF", "1. Kl."]  # services/gdb.py


class FeststellungDto(OrmBase):
    id: uuid.UUID
    patient_id: uuid.UUID
    gdb: int | None
    valid_from: str | None
    valid_until: str | None
    merkzeichen: list[str]
    impairments: list[str]
    ausweis_valid_until: str | None
    note: str | None
    authority: str | None
    file_reference: str | None
    source: str
    document_reference_id: uuid.UUID | None
    created_at: datetime


class FeststellungCreateRequest(BaseModel):
    gdb: int | None = Field(None, ge=20, le=100)
    valid_from: str | None = None
    valid_until: str | None = None
    merkzeichen: list[Merkzeichen] = []
    impairments: list[str] = []
    ausweis_valid_until: str | None = None
    note: str | None = None
    authority: str | None = None
    file_reference: str | None = None
    document_reference_id: uuid.UUID | None = None

    @field_validator("gdb")
    @classmethod
    def _tens(cls, v):
        if v is not None and v % 10:
            raise ValueError("a GdB is set in steps of ten")
        return v

    @field_validator("impairments")
    @classmethod
    def _no_blank(cls, v):
        return [s.strip() for s in v if s.strip()]


class FeststellungUpdateRequest(FeststellungCreateRequest):
    pass
