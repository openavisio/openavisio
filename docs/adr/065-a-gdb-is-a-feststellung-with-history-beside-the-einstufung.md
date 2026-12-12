# A GdB is a Feststellung with history, beside the Einstufung, not inside it

The Grad der Behinderung (SGB IX) is the second official status a Caregiver keeps stating on forms and looking up in a folder. ADR 042 built the Pflegegrad first and left the GdB for later (#233), with one open question: does the Einstufung generalise, or do the two stay apart. Terms are in `GLOSSARY.md` under "Insurance".

## The decision

**A Feststellung is its own record, one per Bescheid, beside the Einstufung.** The two share only dates, authority, Aktenzeichen and the source Document. Everything that matters differs: six module scores on one side; Merkzeichen, a Schwerbehindertenausweis and a different scale and authority on the other. A shared record with a type column would carry half a dozen fields that are always empty for its type. ADR 042's reasoning holds unchanged: a record with history, not a field on the Patient, because a Feststellung often takes effect retroactively.

**What a Feststellung holds.** The GdB (20 to 100 in steps of ten, empty while an application is pending or after a refusal), valid from, an optional end date when the Feststellung is befristet, the Merkzeichen, the Funktionsbeeinträchtigungen as a list of texts copied from the Bescheid, the date the Ausweis is valid until, the authority, the Aktenzeichen, a note and the source Document. The Funktionsbeeinträchtigungen are what the module scores are to an Einstufung: they say why, in the authority's words. No Einzel-GdB per impairment; a Bescheid rarely prints them.

**Merkzeichen are a closed list.** The nine of § 3 SchwbAwV: G, aG, H, B, Bl, Gl, TBl, RF and 1. Kl. The law forbids any other, so the list is a constant, and each code is shown with its short legal meaning, never with what follows from it.

**The Ausweis is a date on the Feststellung, not a thing of its own.** It can be renewed without a new Bescheid; the family then changes the date. A record for one date would be scaffolding.

**Only the Ausweis expiry produces a reminder**, a deadline Event with ADR 042's lead (90 and 30 days): the family has to apply for the renewal itself, and a fresh application for a Feststellung instead risks a new assessment. A befristete Feststellung is shown with its end date but raises no reminder: the authority owns that date, and ADR 042 already keeps reminders off dates someone else owns.

**The pipeline proposes a Feststellung from the Bescheid**, confirmed on the verification screen like an Einstufung. The backend drops a GdB outside 20 to 100 in steps of ten and any Merkzeichen outside the list.

**A Feststellungsbescheid starts a Widerspruch deadline too.** It carries the same Rechtsbehelfsbelehrung and the same one-month period as a Kassenbescheid (ADR 041), but the classifier only knew Kassen. The classification now reads "a decision by a Kasse or an authority". The internal type name stays.

**The only derived statement is the legal line at GdB 50:** "Schwerbehinderung (ab GdB 50)". No amounts, no tax allowances, no Nachteilsausgleiche, for ADR 042's reasons.

**It appears where the Pflegegrad does.** The doctor and authority Handouts, Intake Form answers, and quotes in the AI Health Assistant with date and source; not the emergency Handout or the Steckbrief. One page "Pflegegrad & GdB" replaces the sidebar entry "Pflegegrad".

## Alternatives, and why not

- **Generalise the Einstufung with a type column.** Mostly empty columns on both sides, and every query and form branches on the type.
- **The Ausweis as a third record.** One date, no history worth keeping apart from the Feststellung it rests on.
- **A reminder for a befristete Feststellung.** Noise on a date the authority owns; shown on the page instead.
- **Stating what a GdB or a Merkzeichen is worth.** Changes by statute and by circumstances the record does not hold; a wrong figure costs the family money.

## Consequences

- A sidebar label changes, so the smoke test changes with it (ADR 033).
- Patient Erasure cascades Feststellungen.
