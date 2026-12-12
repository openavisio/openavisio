#!/usr/bin/env python3
"""A U-Heft yields check-ups, measurements and a birth date, nothing ticked (ADR 066, #487).

The prompt asks; this checks what holds whatever the model returns. No model, no network.
"""
import extraction

MODEL_SAYS = {
    "provider": "Praxis Dr. Sonne",
    "date": "2020-03-01",
    "birth_date": "2020-03-01",
    "medications": [{"name": "Vitamin K"}],
    "observations": [
        {"type": "Körpergewicht", "value": "3450", "unit": "g", "category": "measurement", "date": "2020-03-01"},
        {"type": "Hörscreening", "value": "unauffällig", "category": "lab"},
    ],
    "appointments": [
        {"purpose": "U 3", "date": "2020-04-02", "provider": "Praxis A", "is_future": True},
        {"purpose": "u7A", "date": "2022-12-01"},
        {"purpose": "U5", "date": None},
        {"purpose": "Hüftsonographie", "date": "2020-04-02"},
    ],
    "diagnoses": [],
}


def _run():
    extraction.call_ollama_text = lambda *a, **k: {**MODEL_SAYS}
    extraction.parse_lab_tables = lambda text: []
    return extraction.extract_entities_from_text("U-Heft", "u_heft")["entities"]


def test_u_heft_keeps_only_what_adr_066_maps():
    e = _run()
    assert e["provider"] is None, "a booklet spans practices, so no Correspondent"
    assert e["medications"] == []
    assert [o["type"] for o in e["observations"]] == ["Körpergewicht"]
    assert [(a["purpose"], a["status"], a["is_future"]) for a in e["appointments"]] == [
        ("U3", "done", False), ("U7a", "done", False)], "only dated check-ups, closed as done"
    assert e["date"] == "2022-12-01", "the Document's date is the latest check-up"
    assert e["birth_date"] == "2020-03-01"


def test_other_types_keep_their_provider():
    extraction.call_ollama_text = lambda *a, **k: {**MODEL_SAYS}
    e = extraction.extract_entities_from_text("Brief", "doctor_letter")["entities"]
    assert e["provider"] == "Praxis Dr. Sonne" and len(e["appointments"]) == 4


if __name__ == "__main__":
    test_u_heft_keeps_only_what_adr_066_maps()
    test_other_types_keep_their_provider()
    print("ok")
