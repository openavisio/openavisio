"""Error tracking sends where an error happened, never what it carried (#175).

The pipeline holds decrypted document bytes and per-patient keys in local
variables. These tests raise an error surrounded by such values and read
everything the SDK would put on the wire.
"""

import json
import logging

import pytest
import sentry_sdk
from sentry_sdk.transport import Transport

from app.core import error_tracking
from app.core.config import settings

SECRETS = ("KEK-0123456789abcdef", "Emma Test", "befund_emma.pdf", "Bearer eyJ-session", "Epilepsie G40.2")


class _Wire(Transport):
    """Keeps what would be sent."""

    sent: list[str] = []

    def capture_envelope(self, envelope):
        for item in envelope.items:
            _Wire.sent.append(json.dumps(item.payload.json or {}, default=str))


@pytest.fixture
def wire(monkeypatch):
    _Wire.sent = []
    monkeypatch.setattr(settings, "sentry_dsn", "http://public@glitchtip.test/1")
    assert error_tracking.init_error_tracking("api", transport=_Wire) is True
    yield _Wire.sent
    sentry_sdk.get_client().close()
    sentry_sdk.init()  # no DSN: off again for every other test


def _decrypt_and_fail():
    kek, patient, file_name = SECRETS[0], SECRETS[1], SECRETS[2]  # noqa: F841 — these are the locals at stake
    document_text = f"Arztbrief für {patient}: {SECRETS[4]}"
    raise ValueError(f"could not parse: {document_text}")


def test_without_a_dsn_nothing_starts(monkeypatch):
    monkeypatch.setattr(settings, "sentry_dsn", "")
    assert error_tracking.init_error_tracking("api") is False
    assert not sentry_sdk.get_client().is_active()


def test_an_exception_leaves_as_its_class_and_its_place(wire):
    try:
        _decrypt_and_fail()
    except ValueError as exc:
        sentry_sdk.capture_exception(exc)
    sentry_sdk.flush()

    (event,) = wire
    assert "ValueError" in event and "_decrypt_and_fail" in event and "test_error_tracking" in event
    for secret in SECRETS:
        assert secret not in event, secret
    assert "could not parse" not in event  # the message quotes the document


def test_a_logged_error_leaves_as_its_template(wire):
    """The unhandled-error handler logs with exc_info; file names and people are in the arguments."""
    try:
        _decrypt_and_fail()
    except ValueError:
        logging.getLogger("app.test").error("could not send %s to %s", SECRETS[2], SECRETS[1], exc_info=True)
    sentry_sdk.flush()

    (event,) = wire
    assert "could not send %s to %s" in event
    for secret in SECRETS:
        assert secret not in event, secret


def test_scrub_drops_what_it_does_not_know():
    """An allowlist: a field a later SDK version adds stays inside, whatever it holds."""
    event = {
        "event_id": "abc", "level": "error", "message": SECRETS[1],
        "request": {"url": "https://akte.test/api/x", "headers": {"Authorization": SECRETS[3]}, "data": SECRETS[4]},
        "user": {"email": "eltern@example.org"}, "extra": {"kek": SECRETS[0]}, "breadcrumbs": [{"message": SECRETS[2]}],
        "contexts": {"something_new": SECRETS[4]}, "server_name": "akte-emma",
        "tags": {"component": "worker", "patient": SECRETS[1]},
        "exception": {"values": [{"type": "ValueError", "value": SECRETS[4], "module": "builtins", "stacktrace": {"frames": [
            {"filename": "app/workers/pipeline.py", "function": "extract", "lineno": 7, "vars": {"kek": SECRETS[0]},
             "context_line": SECRETS[4], "pre_context": [SECRETS[1]]}]}}]},
    }
    out = json.dumps(error_tracking.scrub(event))
    for secret in SECRETS + ("eltern@example.org", "akte-emma", "akte.test"):
        assert secret not in out, secret
    assert "pipeline.py" in out and "extract" in out and "ValueError" in out and '"component": "worker"' in out


def test_the_four_settings_are_set(wire):
    options = sentry_sdk.get_client().options
    assert options["include_local_variables"] is False
    assert options["send_default_pii"] is False
    assert options["max_request_body_size"] == "never"
    assert options["before_send"] is error_tracking.scrub
    assert options["max_breadcrumbs"] == 0 and not options["traces_sample_rate"]
