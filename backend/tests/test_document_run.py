"""The run of uploads every page shows the progress of (ADR 008: no Batch)."""

from datetime import UTC, datetime, timedelta

from app.core.document_run import document_run
from tests.test_condition_sources import _auth, _doc, _setup

T0 = datetime(2026, 12, 1, 9, 0, tzinfo=UTC)


def _at(minutes):
    return T0 + timedelta(minutes=minutes)


def test_a_run_reaches_back_over_uploads_close_together_and_stops_at_a_gap():
    rows = [
        (_at(-600), "completed", "verified"),   # last week's letter: not part of it
        (_at(0), "completed", "extracted"),     # the first of the run, already through
        (_at(5), "failed", "pending"),
        (_at(20), "classified", "pending"),     # still waiting
        (_at(21), "pending", "pending"),
    ]
    assert document_run(rows) == {
        "started_at": _at(0), "total": 4, "in_progress": 2, "done": 2, "failed": 1, "to_review": 1,
    }


def test_with_nothing_in_the_pipeline_it_is_the_latest_group_and_since_overrides_it():
    rows = [(_at(0), "completed", "extracted"), (_at(100), "completed", "verified"), (_at(110), "completed", "extracted")]
    assert document_run(rows)["total"] == 2
    assert document_run(rows)["to_review"] == 1
    watched = document_run(rows, since=_at(0))
    assert (watched["total"], watched["in_progress"], watched["to_review"]) == (3, 0, 2)
    assert document_run([]) == {"started_at": None, "total": 0, "in_progress": 0, "done": 0, "failed": 0, "to_review": 0}


async def test_the_endpoint_counts_only_the_patients_own_documents(client, db):
    u, p = await _setup(db)
    h = await _auth(client)
    waiting = await _doc(db, u, p, "a.pdf", "2024-01-01")
    waiting.processing_status = "classified"
    done = await _doc(db, u, p, "b.pdf", "2024-02-01")
    done.processing_status = "completed"
    await db.commit()

    r = (await client.get(f"/api/patients/{p.id}/documents/run", headers=h)).json()
    assert (r["total"], r["in_progress"], r["done"], r["to_review"]) == (2, 1, 1, 1)
    assert (await client.get(f"/api/patients/{p.id}/documents/run")).status_code in (401, 403)
