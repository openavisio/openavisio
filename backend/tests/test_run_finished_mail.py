"""ADR 068: one mail when a larger run of uploads is through, and a switch to turn it off."""

import contextlib
from datetime import UTC, datetime, timedelta

import app.services.email as email
from app.core import database
from app.core.security import hash_password
from app.models.access import PatientAccess
from app.models.document import DocumentReference
from app.models.patient import Patient
from app.models.system import SystemSetting
from app.models.user import User


async def _patient_with_run(db, statuses: list[str]) -> str:
    u = User(email="runmail@t.com", hashed_password=hash_password("Pass1!"), role="user",
             is_active=True, first_name="R", last_name="Mail")
    # has access too, but uploaded nothing: the run is not theirs to hear about
    other = User(email="bystander@t.com", hashed_password=hash_password("Pass1!"), role="user",
                 is_active=True, first_name="B", last_name="Stander")
    db.add_all([u, other])
    await db.commit()
    p = Patient(given_name="Lena", family_name="Geheim", birth_date="2019-05-14", created_by=u.id)
    db.add(p)
    await db.commit()
    db.add(PatientAccess(patient_id=p.id, user_id=u.id, access_level="admin", granted_at=datetime.now(UTC)))
    db.add(PatientAccess(patient_id=p.id, user_id=other.id, access_level="read", granted_at=datetime.now(UTC)))
    now = datetime.now(UTC)
    for i, status in enumerate(statuses):
        db.add(DocumentReference(patient_id=p.id, owner_id=u.id, file_name=f"{i}.pdf", processing_status=status,
                                 verification_status="extracted", created_at=now - timedelta(minutes=i)))
    await db.commit()
    return str(p.id)


async def _sent(monkeypatch, db, patient_id: str, claimed: list | None = None) -> list[tuple[str, str, str, str]]:
    @contextlib.asynccontextmanager
    async def session():
        yield db

    async def smtp(_db):
        return {"host": "x", "port": 25, "user": None, "password": None, "from_address": "x@x"}

    async def claim(_patient, _start, total):
        if claimed is not None:
            claimed.append(total)
        return True

    out = []
    monkeypatch.setattr(database, "AsyncSessionLocal", session)
    monkeypatch.setattr(email, "_get_smtp_config", smtp)
    monkeypatch.setattr(email, "_claim_run_mail", claim)
    monkeypatch.setattr(email, "_send_smtp", lambda _cfg, to, subject, html, text: out.append((to, subject, html, text)))
    await email.send_run_finished_notification(patient_id)
    return out


async def test_a_finished_run_is_mailed_with_its_counts_and_no_name(monkeypatch, db):
    patient_id = await _patient_with_run(db, ["completed"] * 5 + ["failed"])
    (to, subject, html, text), = await _sent(monkeypatch, db, patient_id)
    assert to == "runmail@t.com"
    assert "6 documents have been processed." in text and "Failed: 1." in text
    assert "Geheim" not in subject + html + text


async def test_the_name_appears_once_content_is_switched_on(monkeypatch, db):
    patient_id = await _patient_with_run(db, ["completed"] * 5)
    db.add(SystemSetting(key="notify.include_content", value="true"))
    await db.commit()
    (_, _, _, text), = await _sent(monkeypatch, db, patient_id)
    assert "5 documents have been processed for Lena Geheim." in text and "Failed" not in text


async def test_nothing_is_mailed_while_a_letter_is_still_in_the_pipeline(monkeypatch, db):
    patient_id = await _patient_with_run(db, ["completed"] * 5 + ["extracting"])
    assert await _sent(monkeypatch, db, patient_id) == []


async def test_a_handful_of_letters_is_not_worth_a_mail(monkeypatch, db):
    patient_id = await _patient_with_run(db, ["completed"] * (email.RUN_MAIL_MIN - 1))
    assert await _sent(monkeypatch, db, patient_id) == []


async def test_switched_off_mails_nothing_and_claims_nothing(monkeypatch, db):
    patient_id = await _patient_with_run(db, ["completed"] * 5)
    assert (await email.notify_settings(db))["run_finished"] is True
    db.add(SystemSetting(key="notify.run_finished", value="false"))
    await db.commit()
    claimed: list = []
    assert await _sent(monkeypatch, db, patient_id, claimed) == []
    assert claimed == []


class _Redis:
    def __init__(self, store):
        self.store = store

    async def get(self, key):
        return self.store.get(key)

    async def set(self, key, value, nx=False, ex=None):
        if nx and key in self.store:
            return None
        self.store[key] = value
        return True

    async def aclose(self):
        pass


async def test_a_run_is_claimed_once_and_again_only_when_it_grew(monkeypatch):
    import redis.asyncio as aioredis

    store: dict = {}
    monkeypatch.setattr(aioredis, "from_url", lambda _url: _Redis(store))
    start = datetime(2026, 12, 13, 9, 0, tzinfo=UTC)
    assert await email._claim_run_mail("p", start, 120) is True
    # a retry ends the same run a second time
    assert await email._claim_run_mail("p", start, 120) is False
    # one letter added to it is not a new occasion, five are
    assert await email._claim_run_mail("p", start, 121) is False
    assert await email._claim_run_mail("p", start, 125) is True


async def test_a_letter_leaving_the_pipeline_schedules_the_look_and_a_step_inside_it_does_not(monkeypatch, db):
    from app.workers import pipeline

    patient_id = await _patient_with_run(db, ["extracting"])
    doc = (await db.execute(DocumentReference.__table__.select())).first()

    @contextlib.asynccontextmanager
    async def session():
        yield db

    scheduled = []
    monkeypatch.setattr(database, "AsyncSessionLocal", session)
    monkeypatch.setattr(pipeline.run_finished_check, "apply_async",
                        lambda args, countdown: scheduled.append((args, countdown)))
    await pipeline._update_doc(str(doc.id), processing_status="embedding")
    assert scheduled == []
    await pipeline._update_doc(str(doc.id), processing_status="failed")
    await pipeline._update_doc(str(doc.id), processing_status="completed")
    # later than the 30 s after which a failed stage is tried again
    assert scheduled == [((patient_id,), pipeline.RUN_CHECK_DELAY)] * 2 and pipeline.RUN_CHECK_DELAY > 30
