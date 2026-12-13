# A few letters go ahead of an archive

**Status:** accepted (2026-12-13)

**Depends on:** ADR 008 (no Batch), ADR 067 (extraction oldest first), #152 (one GPU queue)

The GPU stages run one at a time, in the order they were queued. A family that uploads a hundred letters occupies that queue for hours, and the one letter somebody uploads in the meantime, theirs or another family's, waited behind all of them.

## The decision

**Work on the queues has one of two priorities: express or normal.** Redis has no priorities of its own; the broker keeps one list per step and asks the express one first. What is queued without a mark is normal.

**The priority is decided once, when a letter is queued for OCR.** A letter is express while at most three letters of its *burst* are in the pipeline. A burst is what was uploaded with it, less than half an hour apart; unlike a run (ADR 008) it does not reach back across a longer pause. So a letter uploaded an hour into an archive's processing is a burst of one and goes ahead. The first three letters of an archive are express too: nobody knows yet that ninety-seven follow.

**A letter keeps its priority through every stage.** Each stage queues the next with the priority it was delivered with.

**A retry is queued by the same rule.** Retrying two failed letters of a finished archive is a small thing and goes ahead. An intake form is always express: it is one form, and somebody waits to fill it in.

**An express extraction turn takes its own letter.** By ADR 067 a turn goes to the Patient's oldest waiting letter, which during an archive is never the one that went ahead. A normal turn still takes the oldest. No turn is lost: an express turn whose letter is already taken takes the oldest like any other.

**The worker holds one task ahead, not four.** What it has already taken from the broker cannot be overtaken.

## What it does not do

- A straggler uploaded minutes after an archive belongs to its burst and waits with it.
- An express letter waits for the task that is running and the one the worker already holds.
- The letter that went ahead is extracted out of date order (ADR 067 never re-sorted latecomers either).
- Nothing is stored: the priority lives in the queued message. Work queued before this change sits in the express list and drains first, once.
