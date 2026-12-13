"""ADR 069: a few letters do not wait behind an archive."""

from datetime import UTC, datetime, timedelta
from types import SimpleNamespace

from app.core.document_run import EXPRESS_MAX, burst_in_progress
from app.workers import pipeline
from app.workers.celery_app import EXPRESS, NORMAL, celery_app
from app.workers.pipeline import _same_priority, claim_next_for_extraction, upload_priority
from tests.test_condition_sources import _doc, _setup

T0 = datetime(2026, 12, 13, 9, 0, tzinfo=UTC)


def _at(minutes: int) -> datetime:
    return T0 + timedelta(minutes=minutes)


def test_a_burst_counts_what_was_uploaded_with_it_and_is_still_waiting():
    archive = [(_at(i), "pending", "pending") for i in range(10)]
    assert burst_in_progress(archive, _at(9)) == 10
    # the third letter of an archive does not know yet that 97 follow
    assert burst_in_progress(archive, _at(2)) == 3
    # an hour into the archive's processing, one more letter is a burst of one
    late = (_at(70), "pending", "pending")
    assert burst_in_progress([*archive, late], _at(70)) == 1
    # a straggler five minutes after the archive belongs to it
    straggler = (_at(14), "pending", "pending")
    assert burst_in_progress([*archive, straggler], _at(14)) == 11
    # what is through does not count: retrying two failed letters of a finished archive is a small thing
    done = [(_at(i), "completed", "extracted") for i in range(10)]
    assert burst_in_progress([*done, (_at(3), "pending", "pending")], _at(9)) == 1


async def test_a_few_letters_are_express_and_an_archive_is_not(db):
    u, p = await _setup(db)
    docs = []
    for i in range(EXPRESS_MAX + 2):
        d = await _doc(db, u, p, f"{i}.pdf", "2024-01-01")
        d.processing_status = "pending"
        d.created_at = _at(i)
        docs.append(d)
    await db.commit()
    assert await upload_priority(db, docs[0]) == EXPRESS
    assert await upload_priority(db, docs[EXPRESS_MAX - 1]) == EXPRESS
    assert await upload_priority(db, docs[EXPRESS_MAX]) == NORMAL
    assert await upload_priority(db, docs[-1]) == NORMAL


def test_a_letter_keeps_its_place_through_the_stages():
    def task(info):
        return SimpleNamespace(request=SimpleNamespace(delivery_info=info))

    assert _same_priority(task({"priority": EXPRESS})) == {"priority": EXPRESS}
    assert _same_priority(task({"priority": NORMAL})) == {"priority": NORMAL}
    # called without a broker (tests, eager): nothing to pass on, the default applies
    assert _same_priority(task(None)) == {}
    assert _same_priority(task({})) == {}


async def test_an_express_turn_takes_its_own_letter_and_a_normal_turn_the_oldest(db):
    u, p = await _setup(db)

    async def classified(name, issued):
        d = await _doc(db, u, p, name, issued)
        d.processing_status = "classified"
        await db.commit()
        return d

    old = await classified("2019.pdf", "2019-03-01")
    new = await classified("2026.pdf", "2026-12-01")
    assert await claim_next_for_extraction(db, str(new.id), own_first=True) == str(new.id)
    # its letter is gone already: the express turn is not lost, it takes what waits
    assert await claim_next_for_extraction(db, str(new.id), own_first=True) == str(old.id)

    older = await classified("2018.pdf", "2018-01-01")
    newer = await classified("2025.pdf", "2025-01-01")
    assert await claim_next_for_extraction(db, str(newer.id)) == str(older.id)


def test_unmarked_work_is_normal_and_the_worker_holds_nothing_ahead():
    assert EXPRESS < NORMAL  # with Redis the lower step is asked first
    assert celery_app.conf.broker_transport_options["priority_steps"] == [EXPRESS, NORMAL]
    assert celery_app.conf.task_default_priority == NORMAL
    assert celery_app.conf.worker_prefetch_multiplier == 1


async def test_a_retry_is_queued_with_the_priority_of_its_burst(client, db, monkeypatch):
    from tests.test_document_run import _auth

    u, p = await _setup(db)
    h = await _auth(client)
    d = await _doc(db, u, p, "failed.pdf", "2024-01-01")
    d.processing_status = "failed"
    await db.commit()
    queued = []
    monkeypatch.setattr(pipeline.ocr_stage, "apply_async",
                        lambda args, priority: queued.append((args, priority)) or SimpleNamespace(id="t"))
    r = await client.post(f"/api/documents/{d.id}/retry", headers=h)
    assert r.status_code == 200 and queued == [((str(d.id),), EXPRESS)]
