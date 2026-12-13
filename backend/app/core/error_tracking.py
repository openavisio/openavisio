"""Error tracking with stack traces, to a self-hosted GlitchTip (#175).

Dormant until SENTRY_DSN is set. GlitchTip speaks Sentry's protocol, so this
is the Sentry SDK pointed at our own server.

What leaves the process is the hard part. The pipeline holds decrypted
document bytes and per-patient keys in local variables, exception messages
quote the text they choked on, and log lines name files and people. So an
event is not filtered, it is rebuilt: `scrub` copies the few fields listed
here and drops everything else. A stack trace is file, function and line; an
exception is its class; a log line is its template without the values.
"""

import logging

from app.core.config import settings

logger = logging.getLogger(__name__)

_FRAME = ("filename", "function", "module", "lineno", "in_app")
_TOP = ("event_id", "timestamp", "level", "platform", "release", "environment", "logger", "transaction")


def scrub(event: dict, hint: dict | None = None) -> dict:
    """The event as it may leave: where it happened and what kind of error, nothing it carried."""
    out = {k: event[k] for k in _TOP if k in event}
    out["tags"] = {k: v for k, v in (event.get("tags") or {}).items() if k == "component"}
    values = []
    for exc in (event.get("exception") or {}).get("values") or []:
        frames = [{k: f[k] for k in _FRAME if k in f} for f in (exc.get("stacktrace") or {}).get("frames") or []]
        values.append({"type": exc.get("type"), "module": exc.get("module"), "stacktrace": {"frames": frames}})
    if values:
        out["exception"] = {"values": values}
    template = (event.get("logentry") or {}).get("message")
    if template:
        out["logentry"] = {"message": template}  # "error %s on %s %s", never what filled it
    return out


def init_error_tracking(component: str, transport=None) -> bool:
    """Start reporting for the API or a worker. False, and nothing happens, without a DSN."""
    if not settings.sentry_dsn:
        return False
    import sentry_sdk

    sentry_sdk.init(
        dsn=settings.sentry_dsn,
        environment=settings.sentry_environment or None,
        # The four settings #175 names. Each alone would leak: frame locals hold
        # document bytes and keys, request bodies are uploads, and "PII" covers
        # cookies, headers and the user's address.
        include_local_variables=False,
        send_default_pii=False,
        max_request_body_size="never",
        before_send=scrub,
        # errors only: no performance traces, and no trail of log lines and
        # outgoing requests attached to each event
        traces_sample_rate=0.0,
        max_breadcrumbs=0,
        transport=transport,
    )
    sentry_sdk.set_tag("component", component)
    logger.info("error tracking on for %s", component)
    return True
