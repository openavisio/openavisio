"""A user reports a problem to the operator (ADR 053, amended).

The mail holds the user's words and how a document was read, in counts. It
never holds what the document says.
"""

import json

from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

import app.services.email as email
from app.core.config import settings
from app.core.encryption import encrypt_str
from app.core.patient_keys import get_patient_kek
from tests.test_document_share_links import _auth, _document, _patient, _user

SECRETS = ("Hämoglobin", "14.1", "Epilepsy", "Emma", "befund.pdf")


def _mail(monkeypatch, operator="ops@t.com"):
    sent = []
    monkeypatch.setattr(settings, "ops_alert_email", operator)

    async def smtp(db):
        return {"from_address": "x@t.com"}
    monkeypatch.setattr(email, "_get_smtp_config", smtp)
    monkeypatch.setattr(email, "_send_smtp",
                        lambda cfg, to, subject, html, text, reply_to=None: sent.append((to, subject, text, reply_to)))
    return sent


async def _lab_document(db: AsyncSession, owner_email: str):
    owner = await _user(db, owner_email)
    patient = await _patient(db, owner)
    doc = await _document(db, patient, owner)
    kek = await get_patient_kek(db, patient.id)
    doc.document_classification = "lab_report"
    doc.extracted_text = encrypt_str("Hämoglobin\n14.1 10.7 - 13.9 g/dl\n<table><tr><td>x</td></tr></table>", kek)
    doc.extraction_json = encrypt_str(json.dumps({
        "summary": "Epilepsy", "diagnoses": [], "lab_unread": 12,
        "observations": [{"type": "Hämoglobin", "value": "14.1"}] * 4}), kek)
    await db.commit()
    return doc


async def test_a_report_reaches_the_operator_with_who_and_where(client: AsyncClient, db: AsyncSession, monkeypatch):
    sent = _mail(monkeypatch)
    await _user(db, "report_plain@t.com")
    h = await _auth(client, "report_plain@t.com")
    r = await client.post("/api/problem-reports", json={"message": "Der Kalender zeigt nichts an.", "page": "/patients/x/calendar"}, headers=h)
    assert r.status_code == 200 and r.json() == {"sent": True}
    (to, subject, text, reply_to), = sent
    assert to == "ops@t.com" and reply_to == "report_plain@t.com"
    assert "Der Kalender zeigt nichts an." in text and "/patients/x/calendar" in text and "report_plain@t.com" in text


async def test_a_document_is_described_in_counts_not_in_content(client: AsyncClient, db: AsyncSession, monkeypatch):
    sent = _mail(monkeypatch)
    doc = await _lab_document(db, "report_doc@t.com")
    h = await _auth(client, "report_doc@t.com")
    r = await client.post("/api/problem-reports", json={"message": "Es fehlen Werte.", "document_id": str(doc.id)}, headers=h)
    assert r.json() == {"sent": True}
    text = sent[0][2]
    assert "lab_report" in text and "observations 4" in text and "lab result lines not read: 12" in text and "1 tables" in text
    for secret in SECRETS:
        assert secret not in text, secret


async def test_someone_elses_document_cannot_be_reported_on(client: AsyncClient, db: AsyncSession, monkeypatch):
    sent = _mail(monkeypatch)
    doc = await _lab_document(db, "report_owner@t.com")
    await _user(db, "report_stranger@t.com")
    h = await _auth(client, "report_stranger@t.com")
    r = await client.post("/api/problem-reports", json={"message": "Zeig mir das.", "document_id": str(doc.id)}, headers=h)
    assert r.status_code in (403, 404) and sent == []


async def test_without_an_operator_the_page_is_told_so(client: AsyncClient, db: AsyncSession, monkeypatch):
    sent = _mail(monkeypatch, operator="")
    await _user(db, "report_noop@t.com")
    h = await _auth(client, "report_noop@t.com")
    r = await client.post("/api/problem-reports", json={"message": "Hallo?"}, headers=h)
    assert r.status_code == 200 and r.json() == {"sent": False} and sent == []
    assert (await client.post("/api/problem-reports", json={"message": "Hallo?"})).status_code in (401, 403)
