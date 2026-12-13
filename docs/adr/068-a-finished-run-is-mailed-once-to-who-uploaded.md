# A finished run is mailed once, to who uploaded

**Status:** accepted (2026-12-13)

**Depends on:** ADR 008 (no Batch), ADR 054 (mails name their occasion), #251 (no health data in mails)

Somebody who uploads a hundred letters closes the page and has no way to learn that they are through, short of looking again. The mail per processed document (ADR 054) is off by default for a reason: a hundred mails are worse than none.

## The decision

**When nothing of a run is left in the pipeline, one mail goes out.** A run is what the run panel shows (ADR 008): uploads less than half an hour apart. The mail says how many documents were processed and how many failed. Counts are not health data; the Patient's name appears only with "Details in emails".

**Only a run of five or more documents is mailed.** A few letters are through before anyone would wait for a mail.

**It goes to who uploaded**, not to everyone with access: they are the ones waiting. An uploader who has lost access since gets nothing.

**A run is mailed once.** A retry ends the same run a second time and mails nothing. If letters are added to a run that was already mailed, a second mail follows once there are five more. What was mailed is remembered in Redis for a week, not in the database: it is no part of the record.

**The look happens 90 seconds after a letter left the pipeline**, as its own task. A failed stage is retried after 30 seconds, so "failed" on the last letter is final only after that; and the mail never holds up the GPU worker.

**The switch is per Deployment and on by default**, beside the other mails on the family page (ADR 054). A switch per person stays its own issue.

## Consequences

- Without SMTP nothing is sent and nothing is remembered.
- Two runs of one Patient that touch (under half an hour apart) are one run and one mail.
- If Redis forgets (restart without persistence), a retry after that may mail a run a second time.
