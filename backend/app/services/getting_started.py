"""Derive guidance from the current record. No events, counters or history of visits."""
import uuid
from datetime import UTC, datetime

from fastapi import HTTPException
from pydantic import BaseModel
from sqlalchemy import exists, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth.access import AccessLevel, resolve_patient_access
from app.core.config import settings
from app.models.calendar import CalendarEvent
from app.models.chat import ChatMessage
from app.models.document import DocumentReference
from app.models.patient import Patient
from app.models.system import SystemSetting
from app.models.user import User
from app.services.email import NOTIFY_DEFAULTS


class GettingStarted(BaseModel):
    account: uuid.UUID
    can_edit: bool
    assistant: bool
    reminders: bool
    uploaded: bool
    reviewed: bool
    asked: bool
    scheduled: bool
    review_id: uuid.UUID | None


async def getting_started(patient_id: uuid.UUID, user: User, db: AsyncSession) -> GettingStarted:
    level = await resolve_patient_access(patient_id, user, db)
    if level is None or settings.demo_locked_upload_sha256:
        raise HTTPException(status_code=404)
    doc = (DocumentReference.patient_id == patient_id, DocumentReference.is_deleted.is_(False))
    can_edit = level >= AccessLevel.contribute
    available = await db.scalar(select(exists().where(
        Patient.id == patient_id, Patient.is_deleted.is_(False), Patient.active.is_(True),
    )))
    if not available:
        raise HTTPException(status_code=404)

    # Read only non-secret switches. Never load a letter, chat content or SMTP credentials.
    fields = (await db.execute(select(
        exists().where(*doc),
        exists().where(*doc, DocumentReference.verification_status == "verified"),
        exists().where(ChatMessage.patient_id == patient_id, ChatMessage.user_id == user.id,
                       ChatMessage.is_deleted.is_(False), ChatMessage.role == "user"),
        exists().where(CalendarEvent.patient_id == patient_id, CalendarEvent.is_deleted.is_(False),
                       CalendarEvent.status == "scheduled", CalendarEvent.start_at >= datetime.now(UTC).date().isoformat()),
        select(DocumentReference.id).where(*doc, DocumentReference.verification_status == "extracted")
        .order_by(DocumentReference.created_at.desc(), DocumentReference.id).limit(1).scalar_subquery(),
        exists().where(SystemSetting.key == "smtp.host", SystemSetting.value != ""),
        select(SystemSetting.value).where(SystemSetting.key == "notify.event_reminder").scalar_subquery(),
    ))).one()
    uploaded, reviewed, asked, scheduled, review_id, smtp, notify = fields
    reminders = bool(settings.smtp_host or smtp) and (notify or str(NOTIFY_DEFAULTS["event_reminder"])).lower() == "true"
    return GettingStarted(
        account=user.id, can_edit=can_edit, assistant=bool(settings.ai_service_url), reminders=reminders,
        uploaded=uploaded, reviewed=reviewed, asked=asked, scheduled=scheduled,
        review_id=review_id if can_edit else None,
    )
