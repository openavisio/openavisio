"""Lab results the OCR wrote in lines, not in a table, are still read.

On 2026-12-12 a report of 47 values came back from the OCR as two small tables
and 43 results in lines. The table reader took the 4 it could see; because it
had found something, the model was told the values were captured. 43 values
were lost and the document was marked done. The layout below is that report's,
with invented values.
"""

import lab_table

REPORT = """# Labor Musterstadt

Musterstr. 12 70000 Musterstadt
Tel. 07000/123-0

## Hämatologie, Basisanalytik

### Blutbild

Leukozyten  
9.50 5.1 - 12.9 G/l  
E/DUR

Hämoglobin  
14.1 10.7 - 13.9 g/dl  
E/DUR

MCH (HbE)  
27.9 24.0 - 30.0 pg  
E/DUR

### Differentialblutbild mikroskopisch wegen des auffälligen Zellbildes

Neutrophile Gran., relativ  
41.0 25 - 60 %  
E/MIK

## Klinische Chemie, Basisanalytik

<table>
  <thead><tr><th>Untersuchung</th><th>Ergebnis</th><th>Referenz/Zielbereich</th><th>Maßeinheit</th></tr></thead>
  <tbody>
    <tr><th>Kalium</th><td>4.4</td><td>3.4 - 4.7</td><td>mmol/l</td></tr>
    <tr><th>Natrium</th><td>139</td><td>138 - 145</td><td>mmol/l</td></tr>
  </tbody>
</table>

CRP  
< 0.6 < 5 mg/l  
S/TUR

## Beurteilung:

Der Wert von 14.1 liegt über 13.9 und sollte kontrolliert werden.
"""


def _by_name(rows):
    return {r["type"]: r for r in rows}


def test_results_in_lines_are_read_beside_the_tables():
    rows = _by_name(lab_table.parse_lab_tables(REPORT))
    assert set(rows) == {"Leukozyten", "Hämoglobin", "MCH (HbE)", "Neutrophile Gran., relativ", "Kalium", "Natrium", "CRP"}
    assert rows["Leukozyten"] == {"type": "Leukozyten", "value": "9.50", "unit": "G/l",
                                  "reference_range": "5.1 - 12.9", "panel": "Blutbild", "category": "lab"}
    assert rows["CRP"]["value"] == "< 0.6" and rows["CRP"]["reference_range"] == "< 5"


def test_the_heading_above_a_result_is_its_panel():
    """The microscopic count is told from the machine's by its heading (#81)."""
    rows = _by_name(lab_table.parse_lab_tables(REPORT))
    assert rows["Neutrophile Gran., relativ"]["panel"].startswith("Differentialblutbild mikroskopisch")


def test_a_letter_with_one_number_line_is_not_a_lab_report():
    letter = "Sehr geehrte Frau Muster,\n\nGewicht\n14.2 13 - 15 kg\n\nMit freundlichen Grüßen"
    assert lab_table.parse_lab_tables(letter) == []
    assert lab_table.parse_lab_tables("Musterstr. 12 70000 Musterstadt\nTel. 07000 123 0") == []


def test_a_cumulative_history_in_lines_is_not_todays_result():
    text = REPORT + "\n## Kumulativbefund\n\nLeukozyten  \n8.1 5.1 - 12.9 G/l\n\nZink  \n19.6 7.7 - 15 umol/l\n"
    rows = lab_table.parse_lab_tables(text)
    assert "Zink" not in _by_name(rows)
    assert [r["value"] for r in rows if r["type"] == "Leukozyten"] == ["9.50"]


def test_result_lines_that_could_not_be_read_are_counted():
    assert lab_table.count_unread_results(REPORT) == 0
    odd = REPORT + "\n## Urin\n\n12.5 8 - 20 mg/l\n3.1 2 - 4 mg/l\n"  # results whose names are missing
    assert lab_table.count_unread_results(odd) == 2


def test_a_table_whose_names_are_row_headers_is_read():
    """Seen in the same report: no column header, the first result inside <thead>."""
    table = (
        "<table><thead><tr><th>Kalium</th><td>4.4</td><td>3.4 - 4.7</td><td>mmol/l</td><td>S/ISE 1)</td></tr></thead>"
        "<tbody><tr><th>Natrium</th><td>139</td><td>138 - 145</td><td>mmol/l</td><td>S/ISE</td></tr></tbody></table>"
    )
    rows = _by_name(lab_table.parse_lab_tables(table))
    assert set(rows) == {"Kalium", "Natrium"}
    assert rows["Kalium"]["value"] == "4.4" and rows["Kalium"]["unit"] == "mmol/l"


def test_the_extraction_says_how_many_results_it_could_not_read(monkeypatch):
    import extraction

    monkeypatch.setattr(extraction, "parse_lab_tables", lab_table.parse_lab_tables)
    monkeypatch.setattr(extraction, "call_ollama_text", lambda text, model, language="en": {"summary": "x"})
    whole = extraction.extract_entities_from_text(REPORT, "lab_report", model="m")["entities"]
    assert len(whole["observations"]) == 7 and "lab_unread" not in whole

    odd = REPORT + "\n## Urin\n\n12.5 8 - 20 mg/l\n3.1 2 - 4 mg/l\n"
    assert extraction.extract_entities_from_text(odd, "lab_report", model="m")["entities"]["lab_unread"] == 2
    # a letter is not searched for results it might have lost
    letter = "Sehr geehrte Frau Muster,\n\n12.5 8 - 20 mg/l\n"
    assert "lab_unread" not in extraction.extract_entities_from_text(letter, "letter", model="m")["entities"]
