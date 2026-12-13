"""Move stored values to the microscopic differential (#81).

Before #81 a white cell counted under the microscope was stored under the code
and panel of the machine count. The heading it was printed under was flattened
on the way in, so the rows alone cannot tell the two apart; the Document's own
extraction still can. A row is moved when every entry of its Document that
matches it (parameter, day, value) stands under a microscopic heading.
"""

import json

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.encryption import decrypt_str
from app.core.patient_keys import get_patient_kek
from app.models.observation import Observation
from app.models.document import DocumentReference
from app.services.lab_codes import MICRO_SUFFIX, canonical_code, is_microscopic, parse_number, resolve_panel


async def recode_microscopic(db: AsyncSession) -> int:
    """Recode in place; returns how many rows changed. Safe to run again."""
    rows = (await db.execute(select(Observation).where(
        Observation.is_deleted == False,  # noqa: E712
        Observation.document_reference_id.is_not(None),
        Observation.code.is_not(None),
        Observation.code.not_like(f"%{MICRO_SUFFIX}"),
    ))).scalars().all()
    rows = [o for o in rows if resolve_panel(o.code + MICRO_SUFFIX, None)]  # white cells only

    entries: dict = {}  # document id -> its extracted observations
    changed = 0
    for obs in rows:
        if obs.document_reference_id not in entries:
            doc = await db.get(DocumentReference, obs.document_reference_id)
            ej = doc.extraction_json if doc else None
            if isinstance(ej, str):
                ej = json.loads(decrypt_str(ej, await get_patient_kek(db, doc.patient_id)) or "{}")
            entries[obs.document_reference_id] = ((ej or {}).get("observations") or [], doc)
        extracted, doc = entries[obs.document_reference_id]
        doc_day = doc.issued_date.isoformat() if doc and doc.issued_date else ""
        same = [e for e in extracted if isinstance(e, dict)
                and canonical_code(e.get("type")) == obs.code
                and (e.get("date") or doc_day)[:10] == (obs.effective_date_time or "")[:10]
                and _same_value(e.get("value"), obs)]
        if same and all(is_microscopic(e.get("panel")) for e in same):
            obs.code = obs.code + MICRO_SUFFIX
            obs.panel = resolve_panel(obs.code, None)
            changed += 1
    return changed


def _same_value(raw, obs: Observation) -> bool:
    number = parse_number(raw)
    if number is not None and obs.value_quantity is not None:
        return abs(number - float(obs.value_quantity)) < 1e-9
    return number is None and obs.value_quantity is None and str(raw or "").strip() == (obs.value_string or "").strip()
