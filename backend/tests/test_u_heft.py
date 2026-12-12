"""A U-Heft feeds the record it already has (ADR 066, #487)."""

import contextlib
from datetime import UTC, date, datetime

from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.patient_keys import ensure_patient_kek
from app.core.security import hash_password
from app.models.access import PatientAccess
from app.models.calendar import CalendarEvent
from app.models.document import DocumentReference
from app.models.observation import Observation
from app.models.patient import Patient
from app.models.user import User


async def _setup(db: AsyncSession, client: AsyncClient):
    u = User(email="uheft@t.com", hashed_password=hash_password("Pass1!"), role="user",
             is_active=True, first_name="T", last_name="User")
    db.add(u)
    await db.commit()
    p = Patient(given_name="Emma", family_name="Test", birth_date="2020-03-01", created_by=u.id)
    db.add(p)
    await db.commit()
    db.add(PatientAccess(patient_id=p.id, user_id=u.id, access_level="admin", granted_at=datetime.now(UTC)))
    await ensure_patient_kek(db, p.id)
    docs = [DocumentReference(patient_id=p.id, owner_id=u.id, file_name=f"heft{i}.pdf",
                              issued_date=date(2022, 12, 1), processing_status="extracted",
                              verification_status="extracted", document_classification="u_heft")
            for i in range(2)]
    db.add_all(docs)
    await db.commit()
    r = await client.post("/api/auth/login", json={"email": "uheft@t.com", "password": "Pass1!"})
    return p, docs, {"Authorization": f"Bearer {r.json()['access_token']}"}


BOOKLET = {
    "observations": [
        {"type": "Körpergewicht", "value": "3450", "unit": "g", "category": "measurement", "date": "2020-03-01"},
        {"type": "Körpergewicht", "value": "5100", "unit": "g", "category": "measurement", "date": "2020-04-02"},
    ],
    "appointments": [
        {"purpose": "U3", "date": "2020-04-02", "provider": "Praxis A", "is_future": False, "status": "done"},
        {"purpose": "U4", "date": "2020-06-10", "provider": "Praxis A", "is_future": False, "status": "done"},
    ],
}


async def test_verify_records_check_ups_done_and_the_birth_date(client: AsyncClient, db: AsyncSession):
    p, (doc, _), h = await _setup(db, client)
    body = {**BOOKLET, "birth_date": "2020-03-02"}
    assert (await client.post(f"/api/documents/{doc.id}/verify", json=body, headers=h)).status_code == 200

    events = (await db.execute(select(CalendarEvent).where(CalendarEvent.patient_id == p.id))).scalars().all()
    assert sorted((e.title, e.status, e.provider) for e in events) == [
        ("U3", "done", "Praxis A"), ("U4", "done", "Praxis A")]
    await db.refresh(p)
    assert p.birth_date == "2020-03-02"


async def test_a_second_upload_proposes_only_what_is_new(client: AsyncClient, db: AsyncSession, monkeypatch):
    from app.core import database
    from app.workers.pipeline import _drop_known

    p, (first, second), h = await _setup(db, client)
    assert (await client.post(f"/api/documents/{first.id}/verify", json=BOOKLET, headers=h)).status_code == 200

    @contextlib.asynccontextmanager
    async def session():
        yield db
    monkeypatch.setattr(database, "AsyncSessionLocal", session)

    again = {
        "birth_date": "2020-03-01",
        "observations": [*BOOKLET["observations"],
                         {"type": "Körpergewicht", "value": "5200", "unit": "g", "category": "measurement",
                          "date": "2020-04-02"}],  # read differently: stays open
        "appointments": [*BOOKLET["appointments"], {"purpose": "U5", "date": "2020-09-01"}],
    }
    await _drop_known(second, again)
    assert [o["value"] for o in again["observations"]] == ["5200"]
    assert [a["purpose"] for a in again["appointments"]] == ["U5"]
    assert "birth_date" not in again, "the same birth date is no proposal"

    # re-extracting the first booklet must not drop its own records, or re-verifying deletes them
    own = {**BOOKLET}
    await _drop_known(first, own)
    assert len(own["observations"]) == 2 and len(own["appointments"]) == 2
    assert (await db.execute(select(Observation).where(Observation.patient_id == p.id,
                                                       Observation.is_deleted.is_(False)))).scalars().all()
