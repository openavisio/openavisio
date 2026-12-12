"""How far a run of uploads is, without a Batch (ADR 008).

A run is what is still in the pipeline plus what was uploaded just before it, reaching
back while two uploads lie under half an hour apart. With nothing in the pipeline it is
the latest such group. A caller that watched a run begin passes its start instead.
"""

from datetime import datetime, timedelta

TERMINAL = ("completed", "failed")
_GAP = timedelta(minutes=30)


def document_run(rows: list[tuple[datetime, str, str]], since: datetime | None = None) -> dict:
    """rows: (created_at, processing_status, verification_status) of a Patient's Documents."""
    rows = sorted(rows, key=lambda r: r[0], reverse=True)
    start = since
    if start is None and rows:
        active = [created for created, status, _ in rows if status not in TERMINAL]
        start = min(active) if active else rows[0][0]
        for created, _, _ in rows:
            if created >= start:
                continue
            if start - created > _GAP:
                break
            start = created
    run = [r for r in rows if start is not None and r[0] >= start]
    in_progress = sum(status not in TERMINAL for _, status, _ in run)
    return {
        "started_at": start if run else None,
        "total": len(run),
        "in_progress": in_progress,
        "done": len(run) - in_progress,
        "failed": sum(status == "failed" for _, status, _ in run),
        "to_review": sum(status == "completed" and verification == "extracted" for _, status, verification in run),
    }
