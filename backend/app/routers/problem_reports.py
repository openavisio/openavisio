"""A user tells the operator that something is wrong (ADR 053, amended).

An error the software notices gets a number and a mail. An error only a person
can see, such as a lab report read with 4 of its 47 values, had no way out. The
report carries the user's own words, the page, the version and who wrote, so the
operator can answer. For a document it adds the facts of how it was read: counts
and states, never a value, a name or a line of its text.
"""

import asyncio
import json
import logging
import uuid
from html import escape
from importlib import metadata

from fastapi import APIRouter, Depends, HTTPException, Request, status
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth.access import require_patient_access
from app.core.config import settings
from app.core.database import get_db
from app.core.encryption import decrypt_str
from app.core.patient_keys import get_patient_kek
from app.core.ratelimit import enforce
from app.deps import get_current_user
from app.models.document import DocumentReference
from app.models.user import User

router = APIRouter()
logger = logging.getLogger(__name__)


class ProblemReport(BaseModel):
    message: str = Field(min_length=3, max_length=4000)
    page: str = Field(default="", max_length=300)
    document_id: uuid.UUID | None = None


class ProblemReportResult(BaseModel):
    # False when this Deployment names no operator or cannot send mail: the
    # page then offers the report as a mail the user sends themselves
    sent: bool


def _version() -> str:
    try:
        return metadata.version("openavisio-backend")
    except metadata.PackageNotFoundError:
        return "?"


async def document_facts(doc: DocumentReference, db: AsyncSession) -> list[str]:
    """How the document was read, in counts and states. Nothing it says."""
    facts = [
        f"document {doc.id}",
        f"classified as {doc.document_classification or '-'}, {doc.content_type or '-'}, {doc.size or 0} bytes",
        f"processing {doc.processing_status or '-'} / {doc.pipeline_stage or '-'}, verification {doc.verification_status or '-'}",
    ]
    try:
        kek = await get_patient_kek(db, doc.patient_id)
        text = decrypt_str(doc.extracted_text, kek) or ""
        ej = doc.extraction_json
        if isinstance(ej, str):
            ej = json.loads(decrypt_str(ej, kek) or "null")
        facts.append(f"text read: {len(text)} characters, {text.lower().count('<table')} tables")
        if isinstance(ej, dict):
            counts = [f"{k} {len(v)}" for k, v in ej.items() if isinstance(v, list)]
            facts.append("extracted: " + (", ".join(counts) or "nothing"))
            if ej.get("lab_unread"):
                facts.append(f"lab result lines not read: {int(ej['lab_unread'])}")
    except Exception as e:  # noqa: BLE001 — a report without these facts is still a report
        facts.append(f"reading facts unavailable ({type(e).__name__})")
    return facts


@router.post("/problem-reports", response_model=ProblemReportResult)
async def report_problem(
    body: ProblemReport,
    request: Request,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    await enforce(f"rl:problem:user:{user.id}", 5, 3600)
    facts: list[str] = []
    if body.document_id:
        doc = (await db.execute(select(DocumentReference).where(
            DocumentReference.id == body.document_id, DocumentReference.is_deleted == False))).scalar_one_or_none()  # noqa: E712
        if not doc:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND)
        await require_patient_access(doc.patient_id, user, db)
        facts = await document_facts(doc, db)

    from app.services.email import _get_smtp_config, _send_smtp

    smtp = await _get_smtp_config(db) if settings.ops_alert_email else None
    if not smtp:
        return ProblemReportResult(sent=False)

    host = request.headers.get("host", "?")
    who = f"{' '.join(filter(None, [user.first_name, user.last_name])) or '-'} <{user.email}>"
    text = "\n".join([
        body.message.strip(), "", "---",
        f"from: {who}", f"host: {host}", f"page: {body.page or '-'}", f"version: {_version()}", *facts,
    ])
    try:
        await asyncio.to_thread(_send_smtp, smtp, settings.ops_alert_email, f"OpenAvisio: Problem gemeldet auf {host}",
                                f"<pre>{escape(text)}</pre>", text, user.email)
    except Exception as e:  # noqa: BLE001 — the user gets the mail to send themselves instead
        logger.warning("could not send problem report: %s", type(e).__name__)
        return ProblemReportResult(sent=False)
    return ProblemReportResult(sent=True)
