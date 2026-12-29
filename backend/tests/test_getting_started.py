"""The optional guide reads existing records only, under normal patient access."""
from datetime import UTC, datetime

import pytest
from fastapi import HTTPException

from app.core.config import settings
from app.models.access import PatientAccess
from app.models.calendar import CalendarEvent
from app.models.chat import ChatMessage
from app.models.document import DocumentReference
from app.models.patient import Patient
from app.models.system import SystemSetting
from app.models.user import User
from app.services.getting_started import getting_started


async def test_progress_is_derived_and_scoped(db, monkeypatch):
    monkeypatch.setattr(settings, "smtp_host", "")
    user = User(email="owner@example.test", hashed_password="unused")
    other = User(email="other@example.test", hashed_password="unused")
    db.add_all([user, other])
    await db.flush()
    patient = Patient(created_by=user.id, given_name="Test", family_name="Record")
    db.add(patient)
    await db.flush()
    with pytest.raises(HTTPException) as exc:
        await getting_started(patient.id, user, db)
    assert exc.value.status_code == 404

    access = PatientAccess(patient_id=patient.id, user_id=user.id, access_level="view",
                           granted_at=datetime.now(UTC))
    doc = DocumentReference(owner_id=user.id, patient_id=patient.id, verification_status="extracted")
    chat = ChatMessage(patient_id=patient.id, user_id=other.id, role="user", content="unused")
    event = CalendarEvent(owner_id=user.id, patient_id=patient.id, start_at="2099-12-01", title="Test")
    db.add_all([access, doc, chat, event])
    await db.flush()
    view = await getting_started(patient.id, user, db)
    assert view.uploaded and view.scheduled
    assert not view.can_edit and not view.reviewed and view.review_id is None
    assert not view.asked and not view.reminders
    access.access_level = "contribute"
    chat.user_id = user.id
    db.add(SystemSetting(key="smtp.host", value="mail.example.test"))
    await db.flush()
    edit = await getting_started(patient.id, user, db)
    assert edit.can_edit and edit.asked and edit.review_id == doc.id and edit.reminders
    doc.verification_status = "verified"
    event.status = "cancelled"
    db.add(SystemSetting(key="notify.event_reminder", value="false"))
    await db.flush()
    checked = await getting_started(patient.id, user, db)
    assert checked.reviewed and not checked.scheduled and not checked.reminders
    doc.is_deleted = chat.is_deleted = True
    await db.flush()
    cleared = await getting_started(patient.id, user, db)
    assert not cleared.asked and not cleared.reviewed and not cleared.uploaded
    monkeypatch.setattr(settings, "demo_locked_upload_sha256", "demo")
    with pytest.raises(HTTPException) as exc:
        await getting_started(patient.id, user, db)
    assert exc.value.status_code == 404
