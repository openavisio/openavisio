# A U-Heft is a source for the record, not a record of its own

**Status:** accepted (2026-11-16)

**Depends on:** ADR 047 (History Facts), ADR 063 (Abilities), #113 (abnormal-value chips)

Families keep the yellow Kinderuntersuchungsheft for years, and it holds facts they are asked for again and again: birth weight, length and head circumference, and the measurements of every check-up. Terms are in `GLOSSARY.md` under "U-Heft".

## The decision

**No new entity.** The U-Heft is a Document, recognised by the classifier, and its extraction maps onto what exists:

- the weight, length and head circumference of each check-up become Measurements dated on that check-up;
- the measurements at birth become Measurements dated on the birth date;
- each check-up done becomes an Event: category appointment, status done, title "U5", the practice from the stamp as its provider, linked to the U-Heft;
- a free-text finding or referral is proposed as a Diagnosis or Recommendation, the same as in a letter;
- the birth date is proposed when the Patient has none or a different one.

**The Document has no Correspondent**, since a booklet spans several practices; each Event names its own. Its issued date is the date of the latest check-up.

**The developmental checkboxes are not extracted.** They are the paediatrician's assessment, so transcribing them is not forbidden as such, but their items come from an age-normed checklist. As Ability Observations they would break ADR 063; as a structure of their own they would be a concept for one booklet. They stay in the Document text, searchable and quotable.

**No percentiles and no due dates.** A percentile curve compares the Patient against a norm (#113, ADR 063). A due-date reminder was not asked for and is not built.

**Other birth data stays in the text.** Gestational week, APGAR and mode of delivery have no home in the record. They are not made into History Facts, which ADR 047 lets come into being only through an Intake Form; an Intake Form that asks finds them by searching the Document as it already does.

**A second upload proposes only what is new.** A proposal that matches the record exactly is dropped: a Measurement of the same kind, day and value; an Event of the same check-up on the same day. A value read differently stays open for the family to decide.

**Several photos make one Document.** The booklet runs to dozens of pages and is photographed at the kitchen table, not scanned. The upload accepts several images and joins them into one PDF in the order chosen. This helps every two-page letter too and ships first, on its own.

## Alternatives, and why not

- **A Vorsorgeuntersuchung entity.** Every field it would hold already has a home; a second copy would drift.
- **A dedicated upload entry point, as for the Intake Form.** An Intake Form says nothing about the Patient and must stay away from extraction; a U-Heft says a lot and belongs in it.
- **Birth data as History Facts from the booklet.** Would open ADR 047's rule for one source; the search path already reaches the text.
- **One Document per photo.** Thirty Documents, thirty dates and thirty rounds of review for one booklet.

## Consequences

- The extraction prompt gets a section for the U-Heft classification. Calibration needs a real booklet, on the calibration box, never in the repository.
- Vaccinations are out of scope; the Impfpass is a different booklet.
