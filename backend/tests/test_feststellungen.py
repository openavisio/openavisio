"""Feststellungen (ADR 065): the GdB beside the Einstufung, the Ausweis as the only reminder."""

from datetime import UTC, date, datetime

from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.patient_keys import ensure_patient_kek
from app.core.security import hash_password
from app.models.access import PatientAccess
from app.models.calendar import CalendarEvent
from app.models.document import DocumentReference
from app.models.einstufung import Einstufung
from app.models.feststellung import Feststellung
from app.models.patient import Patient
from app.models.user import User
from app.services.erasure import erase_patient


async def _setup(db: AsyncSession):
    u = User(email="gdb@t.com", hashed_password=hash_password("Pass1!"), role="user",
             is_active=True, first_name="T", last_name="User")
    db.add(u)
    await db.commit()
    await db.refresh(u)
    p = Patient(given_name="Lena", family_name="Test", birth_date="2019-05-14", created_by=u.id)
    db.add(p)
    await db.commit()
    await db.refresh(p)
    db.add(PatientAccess(patient_id=p.id, user_id=u.id, access_level="admin", granted_at=datetime.now(UTC)))
    await db.commit()
    await ensure_patient_kek(db, p.id)
    await db.commit()
    # plain ids: expire_all() in the checks would otherwise lazy-load them outside a greenlet
    return u, p, u.id, p.id


async def _auth(client: AsyncClient) -> dict:
    r = await client.post("/api/auth/login", json={"email": "gdb@t.com", "password": "Pass1!"})
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


async def _ausweis_events(db: AsyncSession, patient_id) -> list[CalendarEvent]:
    db.expire_all()
    return (await db.execute(select(CalendarEvent).where(
        CalendarEvent.patient_id == patient_id, CalendarEvent.purpose == "ausweis_expiry",
        CalendarEvent.is_deleted == False))).scalars().all()  # noqa: E712


async def test_the_ausweis_date_keeps_exactly_one_reminder(client: AsyncClient, db: AsyncSession):
    u, p, uid, pid = await _setup(db)
    h = await _auth(client)
    r = await client.post(f"/api/patients/{pid}/feststellungen", headers=h, json={
        "gdb": 80, "merkzeichen": ["G", "B", "H"], "valid_from": "2024-02-01", "ausweis_valid_until": "2028-02-29",
        "impairments": ["Entwicklungsstörung", " "],
    })
    assert r.status_code == 201, r.text
    f = r.json()
    assert f["merkzeichen"] == ["G", "B", "H"] and f["impairments"] == ["Entwicklungsstörung"]
    [ev] = await _ausweis_events(db, pid)
    assert ev.start_at == "2028-02-29" and ev.category == "deadline"

    ev.reminder_stage = 1
    await db.commit()
    await client.put(f"/api/feststellungen/{f['id']}", headers=h, json={"ausweis_valid_until": "2031-02-28"})
    [ev] = await _ausweis_events(db, pid)
    assert ev.start_at == "2031-02-28" and ev.reminder_stage == 0  # renewed: remind again

    await client.delete(f"/api/feststellungen/{f['id']}", headers=h)
    assert await _ausweis_events(db, pid) == []


async def test_gdb_and_merkzeichen_are_the_statutory_ones(client: AsyncClient, db: AsyncSession):
    _, p, _, _ = await _setup(db)
    h = await _auth(client)
    url = f"/api/patients/{p.id}/feststellungen"
    assert (await client.post(url, headers=h, json={"gdb": 55})).status_code == 422
    assert (await client.post(url, headers=h, json={"gdb": 10})).status_code == 422
    assert (await client.post(url, headers=h, json={"merkzeichen": ["X"]})).status_code == 422
    assert (await client.post(url, headers=h, json={"merkzeichen": ["TBl", "1. Kl."]})).status_code == 201
    assert (await client.post(url, headers=h, json={"note": "beantragt"})).status_code == 201  # GdB may be empty


async def test_a_feststellungsbescheid_becomes_a_feststellung_not_an_einstufung(client: AsyncClient, db: AsyncSession):
    u, p, uid, pid = await _setup(db)
    h = await _auth(client)
    d = DocumentReference(patient_id=pid, owner_id=uid, file_name="bescheid.pdf", issued_date=date(2026, 3, 2),
                          processing_status="extracted", verification_status="extracted")
    db.add(d)
    await db.commit()
    await db.refresh(d)

    decision = {
        "decision_date": "2026-03-02", "deadline_months": 1, "authority": "Versorgungsamt Heidelberg",
        "file_reference": "AZ 7", "subject": "GdB 70", "pflegegrad": None, "valid_from": "2025-11-01",
        "valid_until": "2030-10-31", "gdb": 70, "merkzeichen": ["BI", "G", "X"],
        "impairments": ["Entwicklungsstörung", "Epilepsie"], "ausweis_valid_until": "2030-10-31",
    }
    did = d.id
    r = await client.post(f"/api/documents/{did}/verify", json={"decision": decision}, headers=h)
    assert r.status_code == 200, r.text

    db.expire_all()
    [f] = (await db.execute(select(Feststellung).where(Feststellung.patient_id == pid))).scalars().all()
    assert f.gdb == 70 and f.merkzeichen == ["G", "Bl"] and f.valid_until == "2030-10-31"
    assert (await db.execute(select(Einstufung).where(Einstufung.patient_id == pid))).first() is None
    events = (await db.execute(select(CalendarEvent).where(
        CalendarEvent.patient_id == pid, CalendarEvent.is_deleted == False))).scalars().all()  # noqa: E712
    titles = sorted(e.title for e in events)
    assert any(t.startswith("Widerspruchsfrist") for t in titles)  # the same deadline as a Kassenbescheid
    assert not any("Einstufung" in t or "Pflegegrad" in t for t in titles)  # befristet: shown, not reminded
    assert [e.purpose for e in events if e.purpose == "ausweis_expiry"] == ["ausweis_expiry"]


async def test_the_chat_and_the_authority_handout_carry_it_and_erasure_removes_it(client: AsyncClient, db: AsyncSession):
    u, p, _, _ = await _setup(db)
    db.add(Feststellung(patient_id=p.id, owner_id=u.id, gdb=60, merkzeichen=["B"], valid_from="2025-01-01",
                        authority="Versorgungsamt"))
    await db.commit()

    from app.routers.chat import _structured_context
    lines, _ = await _structured_context(p.id, db, "de")
    assert any(line.startswith("Feststellung") and "GdB 60" in line and "Merkzeichen B" in line for line in lines)

    from app.services.handout import build
    handout = await build(p.id, "authorities", db)
    [entry] = next(s["entries"] for s in handout["sections"] if s["key"] == "feststellungen")
    assert entry["text"] == "GdB 60 · Merkzeichen B"

    await erase_patient(p.id, u, db)
    assert (await db.execute(select(Feststellung).where(Feststellung.patient_id == p.id))).first() is None


async def test_verifying_a_bescheid_again_keeps_one_record_each(client: AsyncClient, db: AsyncSession):
    """Re-verifying replaced Events and Observations but stacked Einstufungen and Feststellungen."""
    u, p, uid, pid = await _setup(db)
    h = await _auth(client)
    docs = []
    for name in ("pflege.pdf", "gdb.pdf"):
        d = DocumentReference(patient_id=pid, owner_id=uid, file_name=name, issued_date=date(2026, 3, 2),
                              processing_status="extracted", verification_status="extracted")
        db.add(d)
        await db.commit()
        await db.refresh(d)
        docs.append(d.id)
    base = {"decision_date": "2026-03-02", "deadline_months": 1, "authority": "Amt"}
    pflege = {**base, "pflegegrad": 3, "valid_from": "2026-01-01"}
    gdb = {**base, "gdb": 60, "merkzeichen": ["B"], "ausweis_valid_until": "2030-01-31"}
    for _ in range(2):
        assert (await client.post(f"/api/documents/{docs[0]}/verify", json={"decision": pflege}, headers=h)).status_code == 200
        assert (await client.post(f"/api/documents/{docs[1]}/verify", json={"decision": gdb}, headers=h)).status_code == 200

    db.expire_all()
    assert len((await db.execute(select(Einstufung).where(
        Einstufung.patient_id == pid, Einstufung.is_deleted == False))).scalars().all()) == 1  # noqa: E712
    assert len((await db.execute(select(Feststellung).where(
        Feststellung.patient_id == pid, Feststellung.is_deleted == False))).scalars().all()) == 1  # noqa: E712
    assert len(await _ausweis_events(db, pid)) == 1

    # verified again without the GdB: the Feststellung and its reminder go
    assert (await client.post(f"/api/documents/{docs[1]}/verify", json={}, headers=h)).status_code == 200
    assert await _ausweis_events(db, pid) == []


async def test_the_chat_knows_the_pflegegrad_and_the_intake_form_lists_it_once(client: AsyncClient, db: AsyncSession):
    u, p, uid, pid = await _setup(db)
    db.add(Einstufung(patient_id=pid, owner_id=uid, pflegegrad=3, valid_from="2025-04-01", authority="AOK"))
    await db.commit()

    from app.routers.chat import _structured_context
    lines, _ = await _structured_context(pid, db, "de")
    assert any("Pflegegrad 3" in line for line in lines)

    from app.services.intake import record_entries
    entries = await record_entries(pid, db, "de")
    hits = [e for e in entries if "Pflegegrad 3" in e["text"]]
    assert len(hits) == 1 and hits[0]["segment"] == "einstufung"
