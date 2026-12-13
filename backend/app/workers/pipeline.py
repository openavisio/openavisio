"""4-stage document processing pipeline: OCR → Classify → Extract → Embed."""

import asyncio
import logging
import random
import uuid
from datetime import date

import httpx
from celery.exceptions import Retry

from app.workers.celery_app import EXPRESS, NORMAL, celery_app, run_async

logger = logging.getLogger(__name__)

# The provider's rate limit is per contract, shared by every Deployment (#374):
# a 429 waits with a growing pause (15 s up to 4 min, about 20 min in all)
# instead of failing the document. A 5xx is the provider failing once (IONOS
# answers a stray 404 UPSTREAM_REJECTED, aiservice passes it on as 500): two more tries.
_BUSY_RETRIES = 8
_FLAKY_RETRIES = 2


def _wait_if_busy(task, resp: httpx.Response) -> None:
    if resp.status_code == 429:
        limit = _BUSY_RETRIES
    elif resp.status_code >= 500:
        limit = _FLAKY_RETRIES
    else:
        return
    if task.request.retries >= limit:
        return
    pause = max(float(resp.headers.get("retry-after") or 0), 15 * 2 ** min(task.request.retries, 4))
    raise task.retry(countdown=pause + random.uniform(0, 10), max_retries=limit)


async def _get_doc(doc_id: str):
    from sqlalchemy import select
    from app.core.database import AsyncSessionLocal
    from app.models.document import DocumentReference

    async with AsyncSessionLocal() as db:
        result = await db.execute(select(DocumentReference).where(DocumentReference.id == uuid.UUID(doc_id)))
        return result.scalar_one_or_none()


async def _get_org_language() -> str:
    from sqlalchemy import select
    from app.core.database import AsyncSessionLocal
    from app.models.organization import Organization

    async with AsyncSessionLocal() as db:
        result = await db.execute(select(Organization))
        org = result.scalar_one_or_none()
        return org.default_language if org else "en"


async def _get_ai_model(stage: str) -> str | None:
    from sqlalchemy import select
    from app.core.database import AsyncSessionLocal
    from app.models.system import SystemSetting

    async with AsyncSessionLocal() as db:
        result = await db.execute(select(SystemSetting).where(SystemSetting.key == f"ai.model.{stage}"))
        setting = result.scalar_one_or_none()
        return setting.value if setting else None


async def _update_doc(doc_id: str, **kwargs):
    from sqlalchemy import select
    from app.core.database import AsyncSessionLocal
    from app.models.document import DocumentReference

    async with AsyncSessionLocal() as db:
        result = await db.execute(select(DocumentReference).where(DocumentReference.id == uuid.UUID(doc_id)))
        doc = result.scalar_one_or_none()
        if doc:
            for k, v in kwargs.items():
                setattr(doc, k, v)
            await db.commit()
            patient_id = str(doc.patient_id)
    # every way a letter leaves the pipeline passes here, so this is where a run can end (ADR 068)
    if doc and kwargs.get("processing_status") in ("completed", "failed"):
        try:
            run_finished_check.apply_async((patient_id,), countdown=RUN_CHECK_DELAY)
        except Exception as e:  # the mail is a courtesy, the letter's status is not
            logger.warning("Could not schedule the run check for patient %s: %s", patient_id, e)


async def upload_priority(db, doc) -> int:
    """ADR 069: EXPRESS for a few letters, NORMAL for an archive; decided once, when the letter is queued."""
    from sqlalchemy import select
    from app.core.document_run import EXPRESS_MAX, burst_in_progress
    from app.models.document import DocumentReference

    rows = (await db.execute(
        select(DocumentReference.created_at, DocumentReference.processing_status, DocumentReference.verification_status)
        .where(DocumentReference.patient_id == doc.patient_id, DocumentReference.is_deleted.is_(False))
    )).all()
    return EXPRESS if burst_in_progress([tuple(r) for r in rows], doc.created_at) <= EXPRESS_MAX else NORMAL


def _same_priority(task) -> dict:
    """A letter keeps the place in line it got at upload through every stage (ADR 069)."""
    priority = (task.request.delivery_info or {}).get("priority")
    return {} if priority is None else {"priority": priority}


async def claim_next_for_extraction(db, doc_id: str, own_first: bool = False) -> str | None:
    """ADR 067: a Patient's letters are extracted oldest first, whatever order they were uploaded in.

    The queued task is only a turn at the GPU. Whose turn it is gets decided here, when the
    turn comes: the classified Document of the same Patient with the earliest date, undated
    ones last. As many turns are queued as Documents were classified, so nobody is left over.

    ADR 069: an express turn takes its own letter if it is still waiting; otherwise the few
    letters that went ahead in the queue would be spent on the archive's oldest.
    """
    from sqlalchemy import select
    from app.models.document import DocumentReference

    turn = await db.get(DocumentReference, uuid.UUID(doc_id))
    if not turn:
        return None
    doc = (await db.execute(
        select(DocumentReference)
        .where(
            DocumentReference.patient_id == turn.patient_id,
            DocumentReference.processing_status == "classified",
            DocumentReference.is_deleted.is_(False),
        )
        .order_by(
            *([(DocumentReference.id == turn.id).desc()] if own_first else []),
            DocumentReference.issued_date.asc().nulls_last(), DocumentReference.created_at.asc(),
        )
        .limit(1)
        .with_for_update(skip_locked=True)
    )).scalar_one_or_none()
    if not doc:
        return None
    # claimed in the same transaction, so a second worker never takes the same letter
    doc.processing_status = "extracting"
    doc.pipeline_stage = "extraction"
    await db.commit()
    return str(doc.id)


def _document_date(raw):
    """A date the model read off the letter; one in the future is a misread appointment."""
    try:
        found = date.fromisoformat(str(raw)[:10])
    except (ValueError, TypeError):
        return None
    return found if found <= date.today() else None


async def _development(client: httpx.AsyncClient, doc, plain: str, model: str | None, language: str) -> dict:
    """ADR 063, #465: a therapy report's Abilities and Test Attempts, for the Proposal Review.

    Only that class: a doctor letter retells the history, and its anamnesis is never mined.
    A failure here costs the proposals, never the Document.
    """
    if doc.document_classification != "therapy_report":
        return {}
    from sqlalchemy import select
    from app.core.config import settings
    from app.core.database import AsyncSessionLocal
    from app.models.development import Ability
    async with AsyncSessionLocal() as db:
        names = (await db.execute(select(Ability.name).where(
            Ability.patient_id == doc.patient_id, Ability.is_deleted.is_(False)))).scalars().all()
    try:
        resp = await client.post(f"{settings.ai_service_url}/extract/development", json={
            "text": plain, "abilities": list(names), "model": model, "language": language})
        resp.raise_for_status()
        return {k: resp.json().get(k) or [] for k in ("abilities", "test_attempts")}
    except Exception as e:
        logger.warning("Development extraction of document %s failed: %s", doc.id, e)
        return {}


async def _drop_known(doc, entities: dict) -> None:
    """ADR 066: a booklet uploaded again proposes only what the record lacks.

    Records from this same Document do not count: a re-verification replaces them.
    """
    from sqlalchemy import or_, select
    from app.core.database import AsyncSessionLocal
    from app.models.calendar import CalendarEvent
    from app.models.observation import Observation
    from app.models.patient import Patient
    from app.routers.documents import _obs_key, obs_key_of

    async with AsyncSessionLocal() as db:
        def rows(model):
            return select(model).where(
                model.patient_id == doc.patient_id, model.is_deleted.is_(False),
                or_(model.document_reference_id.is_(None), model.document_reference_id != doc.id))
        known_obs = {_obs_key(o.code, o.code_display, o.effective_date_time, o.value_quantity, o.value_string)
                     for o in (await db.execute(rows(Observation))).scalars()}
        known_events = {(e.title, e.start_at[:10]) for e in (await db.execute(rows(CalendarEvent))).scalars()}
        birth_date = (await db.get(Patient, doc.patient_id)).birth_date
    entities["observations"] = [o for o in entities.get("observations") or [] if obs_key_of(o) not in known_obs]
    entities["appointments"] = [a for a in entities.get("appointments") or []
                                if (a.get("purpose"), (a.get("date") or "")[:10]) not in known_events]
    if entities.get("birth_date") == birth_date:
        entities.pop("birth_date")


async def _patient_kek(patient_id) -> bytes:
    from app.core.database import AsyncSessionLocal
    from app.core.patient_keys import get_patient_kek
    async with AsyncSessionLocal() as db:
        return await get_patient_kek(db, patient_id)


async def _decrypt_file(storage_path: str, encrypted_dek: bytes | None, kek: bytes) -> bytes:
    from app.core.encryption import decrypt_document
    from app.core.storage import get_storage
    data = get_storage().read(storage_path)
    return decrypt_document(data, encrypted_dek, kek)


@celery_app.task(bind=True, autoretry_for=(Exception,), max_retries=2, default_retry_delay=30)
def ocr_stage(self, doc_id: str):
    from app.core.config import settings

    async def _run_ocr():
        doc = await _get_doc(doc_id)
        if not doc or not doc.storage_path:
            return
        # Clear any error from a previous run, else a stale message survives a
        # successful re-run and the UI keeps showing "failed".
        await _update_doc(doc_id, processing_status="ocr_processing", pipeline_stage="ocr", processing_error=None)
        try:
            from app.core.encryption import encrypt_str
            kek = await _patient_kek(doc.patient_id)
            file_data = await _decrypt_file(doc.storage_path, doc.encrypted_dek, kek)
            # vision OCR runs one model call per page — generous timeout for multi-page scans (ADR 028)
            async with httpx.AsyncClient(timeout=600, headers=settings.ai_service_headers) as client:
                resp = await client.post(
                    f"{settings.ai_service_url}/ocr",
                    files={"file": (doc.file_name or "file", file_data, doc.content_type or "application/octet-stream")},
                )
                _wait_if_busy(self, resp)
                if resp.status_code == 200:
                    result = resp.json()
                    text = result.get("text", "")
                    confidence = result.get("confidence", 0.0)
                    await _update_doc(doc_id, extracted_text=encrypt_str(text, kek), ocr_confidence=confidence, processing_status="ocr_done", pipeline_stage="ocr")
                    classification_stage.apply_async((doc_id,), **_same_priority(self))
                else:
                    await _update_doc(doc_id, processing_status="failed", processing_error=f"OCR failed: {resp.status_code}")
        except Retry:
            raise
        except Exception as e:
            await _update_doc(doc_id, processing_status="failed", processing_error=(str(e) or type(e).__name__))
            raise

    run_async(_run_ocr())


@celery_app.task(bind=True, autoretry_for=(Exception,), max_retries=2, default_retry_delay=30)
def classification_stage(self, doc_id: str):
    from app.core.config import settings

    async def _run_classify():
        doc = await _get_doc(doc_id)
        if not doc or not doc.extracted_text:
            return
        await _update_doc(doc_id, processing_status="classifying", pipeline_stage="classification")
        try:
            from app.core.encryption import decrypt_str
            plain = decrypt_str(doc.extracted_text, await _patient_kek(doc.patient_id))
            classify_model, language = await asyncio.gather(_get_ai_model("classify"), _get_org_language())
            async with httpx.AsyncClient(timeout=300, headers=settings.ai_service_headers) as client:
                resp = await client.post(
                    f"{settings.ai_service_url}/classify",
                    json={"text": plain, "model": classify_model, "language": language},
                )
                _wait_if_busy(self, resp)
                if resp.status_code == 200:
                    result = resp.json()
                    update_kwargs = dict(
                        document_classification=result.get("document_type"),
                        detected_provider=result.get("provider"),
                        processing_status="classified",
                        pipeline_stage="classification",
                    )
                    # the date is read here already, so the extraction can go oldest first (ADR 067)
                    issued_date = _document_date(result.get("document_date"))
                    if issued_date:
                        update_kwargs["issued_date"] = issued_date
                    await _update_doc(doc_id, **update_kwargs)
                    extraction_stage.apply_async((doc_id,), **_same_priority(self))
                else:
                    await _update_doc(doc_id, processing_status="failed", processing_error=f"Classification failed: {resp.status_code}")
        except Retry:
            raise
        except Exception as e:
            await _update_doc(doc_id, processing_status="failed", processing_error=(str(e) or type(e).__name__))
            raise

    run_async(_run_classify())


@celery_app.task(bind=True, autoretry_for=(Exception,), max_retries=2, default_retry_delay=30)
def extraction_stage(self, doc_id: str, exact: bool = False):
    from app.core.config import settings
    import json

    if not exact:
        async def _claim():
            from app.core.database import AsyncSessionLocal
            async with AsyncSessionLocal() as db:
                express = (self.request.delivery_info or {}).get("priority") == EXPRESS
                return await claim_next_for_extraction(db, doc_id, own_first=express)

        doc_id = run_async(_claim())
        if doc_id is None:
            return
        # a retry (autoretry, _wait_if_busy) re-sends the request's own arguments: it has to
        # come back for the letter this turn took, not draw a new one
        self.request.args, self.request.kwargs = [doc_id], {"exact": True}

    async def _run_extract():
        doc = await _get_doc(doc_id)
        if not doc or not doc.extracted_text:
            return
        # clear a stale error from a failed earlier run — a completed doc must not wear it (like ocr_stage does)
        await _update_doc(doc_id, processing_status="extracting", pipeline_stage="extraction", processing_error=None)
        try:
            from app.core.encryption import decrypt_str, encrypt_str
            kek = await _patient_kek(doc.patient_id)
            plain = decrypt_str(doc.extracted_text, kek)
            extract_model, language = await asyncio.gather(_get_ai_model("extract"), _get_org_language())
            # large multi-page HTML tables through a ~26B model can run minutes (ADR 028)
            async with httpx.AsyncClient(timeout=600, headers=settings.ai_service_headers) as client:
                resp = await client.post(
                    f"{settings.ai_service_url}/extract-entities",
                    json={"text": plain, "document_type": doc.document_classification, "model": extract_model, "language": language},
                )
                _wait_if_busy(self, resp)
                if resp.status_code == 200 and resp.json().get("error"):
                    # the aiservice reports a failed extraction as 200 with an error; it is not a result
                    error = resp.json()["error"]
                    logger.warning("Extraction of document %s failed: %s", doc_id, error)
                    await _update_doc(doc_id, processing_status="failed", processing_error=error)
                elif resp.status_code == 200:
                    extraction = resp.json()
                    entities = extraction.get("entities") or extraction
                    entities.update(await _development(client, doc, plain, extract_model, language))
                    if doc.document_classification == "u_heft":
                        await _drop_known(doc, entities)
                    # the model's date lives inside entities, not at the response top level
                    issued_date = _document_date(entities.get("document_date") or entities.get("date"))
                    # A Kassenbescheid carries no end date, only a decision date and a
                    # period; the Widerspruchsfrist is computed here so the verification
                    # screen can show it and the User can correct it (ADR 041). The
                    # arithmetic lives in the backend, never in the model or the browser.
                    decision = entities.get("decision")
                    if isinstance(decision, dict) and not decision.get("deadline_date"):
                        from app.services.deadlines import parse_iso_date, widerspruch_deadline
                        decided_on = parse_iso_date(decision.get("decision_date"))
                        months = decision.get("deadline_months")
                        months = months if isinstance(months, int) and 1 <= months <= 12 else 1
                        if decided_on:
                            decision["deadline_date"] = widerspruch_deadline(decided_on, months).isoformat()
                            decision["deadline_months"] = months

                    update_kwargs = dict(
                        extraction_json=encrypt_str(json.dumps(entities), kek),
                        processing_status="extracted",
                        verification_status="extracted",
                        pipeline_stage="extraction",
                    )
                    if issued_date:
                        update_kwargs["issued_date"] = issued_date
                    # the model names the issuing practice/lab; it was only ever
                    # buried in the JSON, leaving detected_provider empty
                    provider = (entities.get("provider") or "").strip()
                    if provider:
                        update_kwargs["detected_provider"] = provider[:255]
                    await _update_doc(doc_id, **update_kwargs)
                    embedding_stage.apply_async((doc_id,), **_same_priority(self))
                else:
                    await _update_doc(doc_id, processing_status="failed", processing_error=f"Extraction failed: {resp.status_code}")
        except Retry:
            raise
        except Exception as e:
            await _update_doc(doc_id, processing_status="failed", processing_error=(str(e) or type(e).__name__))
            raise

    run_async(_run_extract())


@celery_app.task(bind=True, autoretry_for=(Exception,), max_retries=2, default_retry_delay=30)
def embedding_stage(self, doc_id: str, quiet: bool = False):
    """quiet: a re-embed (cli.py reembed, #238); the document keeps its status and nobody gets a mail."""
    from app.core.config import settings

    async def _run_embed():
        doc = await _get_doc(doc_id)
        if not doc or not doc.extracted_text:
            return
        if not quiet:
            await _update_doc(doc_id, processing_status="embedding", pipeline_stage="embedding", processing_error=None)
        try:
            from app.core.encryption import decrypt_str, encrypt_str
            kek = await _patient_kek(doc.patient_id)
            # Chunk text
            chunks = _chunk_text(decrypt_str(doc.extracted_text, kek))
            if not chunks:
                if quiet:
                    return
                await _update_doc(doc_id, processing_status="completed", pipeline_stage="done")
                from app.services.email import send_document_processed_notification
                await send_document_processed_notification(doc_id)
                return

            async with httpx.AsyncClient(timeout=60, headers=settings.ai_service_headers) as client:
                resp = await client.post(f"{settings.ai_service_url}/embed", json={"texts": chunks})
                _wait_if_busy(self, resp)
                if resp.status_code != 200:
                    if quiet:
                        raise RuntimeError(f"Embedding failed ({resp.status_code})")
                    await _update_doc(doc_id, processing_status="failed", processing_error="Embedding failed")
                    return
                body = resp.json()
                embeddings = body["embeddings"]

            from sqlalchemy import select
            from app.core.database import AsyncSessionLocal
            from app.models.chat import DocumentChunk
            async with AsyncSessionLocal() as db:
                # Delete old chunks
                existing = await db.execute(select(DocumentChunk).where(DocumentChunk.document_reference_id == uuid.UUID(doc_id)))
                for chunk in existing.scalars().all():
                    await db.delete(chunk)
                for i, (text, emb) in enumerate(zip(chunks, embeddings)):
                    db.add(DocumentChunk(
                        document_reference_id=uuid.UUID(doc_id),
                        patient_id=doc.patient_id,
                        chunk_index=i,
                        content=encrypt_str(text, kek),
                        embedding=emb,
                        embedding_model=body.get("model"),
                    ))
                await db.commit()
            if quiet:
                return
            await _update_doc(doc_id, processing_status="completed", pipeline_stage="done")
            from app.services.email import send_document_processed_notification
            await send_document_processed_notification(doc_id)
        except Retry:
            raise
        except Exception as e:
            if not quiet:
                await _update_doc(doc_id, processing_status="failed", processing_error=(str(e) or type(e).__name__))
            raise

    run_async(_run_embed())


# A failed stage is retried after 30 s, so "failed" is final only once that has passed
RUN_CHECK_DELAY = 90


@celery_app.task
def run_finished_check(patient_id: str):
    """ADR 068: looks a moment after a letter left the pipeline whether the run is through."""
    from app.services.email import send_run_finished_notification
    run_async(send_run_finished_notification(patient_id))


@celery_app.task
def intake_form_stage(form_id: str):
    """ADR 047. Not a Document stage: the form is read for its questions only."""
    async def _read():
        from app.core.database import AsyncSessionLocal
        from app.services.intake import read_form
        async with AsyncSessionLocal() as db:
            await read_form(uuid.UUID(form_id), db)

    run_async(_read())


def _chunk_text(text: str, max_tokens: int = 500, overlap: int = 50) -> list[str]:
    words = text.split()
    chunks = []
    i = 0
    while i < len(words):
        chunk = " ".join(words[i : i + max_tokens])
        chunks.append(chunk)
        i += max_tokens - overlap
    return [c for c in chunks if c.strip()]
