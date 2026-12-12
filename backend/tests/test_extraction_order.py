"""A Patient's letters are extracted oldest first, whatever the upload order (ADR 067)."""

from datetime import date

from app.models.patient import Patient
from app.workers.pipeline import _document_date, claim_next_for_extraction
from tests.test_condition_sources import _doc, _setup


async def _classified(db, u, p, name, issued):
    d = await _doc(db, u, p, name, issued or "2000-01-01")
    d.processing_status = "classified"
    if not issued:
        d.issued_date = None
    await db.commit()
    return d


async def test_the_turn_goes_to_the_oldest_classified_letter_not_to_the_one_queued(db):
    u, p = await _setup(db)
    newest = await _classified(db, u, p, "2025.pdf", "2025-06-01")   # uploaded first
    undated = await _classified(db, u, p, "undated.pdf", None)
    oldest = await _classified(db, u, p, "2019.pdf", "2019-03-01")   # uploaded last
    still_ocr = await _doc(db, u, p, "2001.pdf", "2001-01-01")
    still_ocr.processing_status = "ocr_processing"
    await db.commit()

    # three turns were queued in upload order; each takes the oldest letter still waiting
    order = [await claim_next_for_extraction(db, str(d.id)) for d in (newest, undated, oldest)]
    assert order == [str(oldest.id), str(newest.id), str(undated.id)]
    await db.refresh(oldest)
    assert oldest.processing_status == "extracting"
    # nothing classified is left: a spare turn does nothing
    assert await claim_next_for_extraction(db, str(newest.id)) is None


async def test_a_turn_never_takes_another_patients_letter(db):
    u, p = await _setup(db)
    other = Patient(given_name="Ben", family_name="Other", birth_date="2012-01-01", created_by=u.id)
    db.add(other)
    await db.commit()
    await db.refresh(other)
    theirs = await _classified(db, u, other, "theirs-1990.pdf", "1990-01-01")
    mine = await _classified(db, u, p, "mine-2024.pdf", "2024-01-01")

    assert await claim_next_for_extraction(db, str(mine.id)) == str(mine.id)
    await db.refresh(theirs)
    assert theirs.processing_status == "classified"


def test_a_date_in_the_future_or_no_date_at_all_is_not_a_document_date():
    assert _document_date("2019-03-01") == date(2019, 3, 1)
    assert _document_date("2019-03-01T00:00:00") == date(2019, 3, 1)
    assert _document_date("2999-01-01") is None
    assert _document_date("März 2019") is None
    assert _document_date(None) is None
