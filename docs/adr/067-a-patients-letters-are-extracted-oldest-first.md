# A Patient's letters are extracted oldest first

**Status:** accepted (2026-12-12)

**Depends on:** ADR 004 (document processing), ADR 008 (mass upload, no Batch), #152 (one GPU queue)

A family that onboards an existing Patient uploads a hundred letters at once, in whatever order the folder had them. Extraction then ran in upload order, so a 2025 report was read before the 2019 one it quotes, and the list filled up in no order a person could follow.

## The decision

**The classifier reads the document date.** It already reads the first page for type and sender; the date stands in the same place. The Document gets its `issued_date` at classification. The extraction still reads a date of its own and overwrites it, since it sees the whole text.

**A queued extraction is a turn, not a Document.** `extraction_stage` is still queued once per classified Document, on the one GPU queue. When its turn comes it claims the classified Document of the same Patient with the earliest date (undated last, then upload order) and extracts that one. As many turns as classified Documents, so none is left over. A retry comes back for the Document the turn claimed.

**Per Patient, not across them.** Another family's single new letter keeps its place in the queue; it does not wait behind a stranger's archive. (ADR 069 lets a few letters go ahead of an archive, of any Patient.)

**Still no Batch (ADR 008).** The order comes from the Documents' own state, nothing new is stored.

## What it does not do

OCR stays in upload order: the date is not known before the text is. And the order is as good as the queue is full: a letter uploaded an hour later is read when its turn comes, not re-sorted into what is already done.
