"""The statutory facts behind a Feststellung, and the Ausweis reminder (ADR 065)."""

import uuid

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.calendar import CalendarEvent
from app.models.feststellung import Feststellung

# § 3 SchwbAwV, a closed list: the law forbids any other Merkzeichen
MERKZEICHEN = ["G", "aG", "H", "B", "Bl", "Gl", "TBl", "RF", "1. Kl."]
SCHWERBEHINDERT_FROM = 50  # § 2 Abs. 2 SGB IX


def valid_gdb(v) -> int | None:
    return v if isinstance(v, int) and 20 <= v <= 100 and v % 10 == 0 else None


def clean_merkzeichen(codes) -> list[str]:
    # a Bescheid may print "BI" with a capital i, as the law's own typesetting does
    by_upper = {m.upper(): m for m in MERKZEICHEN}

    def key(c) -> str:
        k = str(c).strip().upper()
        return k[:-1] + "L" if k in ("BI", "GI", "TBI") else k
    out = [by_upper.get(key(c)) for c in (codes or [])]
    return [m for m in MERKZEICHEN if m in out]


def latest_query(patient_id: uuid.UUID):
    return select(Feststellung).where(
        Feststellung.patient_id == patient_id, Feststellung.is_deleted == False,  # noqa: E712
    ).order_by(Feststellung.valid_from.desc().nullslast(), Feststellung.created_at.desc())


async def sync_ausweis_reminder(db: AsyncSession, patient_id: uuid.UUID, user_id: uuid.UUID) -> None:
    """One deadline per Patient for the current Ausweis: the family applies for the renewal itself."""
    await db.flush()
    latest = (await db.execute(latest_query(patient_id).limit(1))).scalar_one_or_none()
    when = latest.ausweis_valid_until[:10] if latest and latest.ausweis_valid_until else None
    event = (await db.execute(select(CalendarEvent).where(
        CalendarEvent.patient_id == patient_id, CalendarEvent.purpose == "ausweis_expiry",
        CalendarEvent.is_deleted == False, CalendarEvent.status == "scheduled",  # noqa: E712
    ))).scalars().first()
    if not when:
        if event:
            event.is_deleted = True
        return
    if event and event.start_at[:10] == when:
        return
    if not event:
        event = CalendarEvent(
            patient_id=patient_id, owner_id=user_id, category="deadline", all_day=True,
            title="Schwerbehindertenausweis läuft ab",
            description="Die Verlängerung wird beim Versorgungsamt beantragt.",
            purpose="ausweis_expiry", source="feststellung",
        )
        db.add(event)
    event.start_at = when
    event.provider = latest.authority
    event.reminder_stage = 0
    event.reminder_sent_at = None
