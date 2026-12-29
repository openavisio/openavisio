"""A public http:// APP_URL is said out loud at startup; the app still starts."""

import logging

import pytest

from app import main
from app.core.config import Settings, settings

PROD = {"environment": "production", "app_secret": "x" * 32, "document_encryption_key": "k",
        "database_url": "postgresql+asyncpg://u:p@db/vaultdb", "rate_limit_enabled": True}


@pytest.mark.parametrize(("url", "warns"), [
    ("http://health.example.com", True),
    ("http://8.8.8.8:8080", True),
    ("https://health.example.com", False),
    ("http://localhost:3000", False),
    ("http://127.0.0.1", False),
    ("http://192.168.1.50", False),
    ("http://[fd00::1]", False),
    ("", False),
])
def test_which_addresses_warn(url: str, warns: bool):
    assert Settings(**PROD, app_url=url).public_without_https is warns


def test_development_never_warns():
    assert not Settings(environment="development", app_url="http://health.example.com").public_without_https


async def test_startup_logs_the_warning_and_goes_on(monkeypatch, caplog):
    async def idle(*_):
        return None

    monkeypatch.setattr(main, "setup_log_handler", lambda *_, **__: None)
    monkeypatch.setattr(main, "start_log_subscriber", idle)
    monkeypatch.setattr(main, "start_db_flush_task", idle)
    monkeypatch.setattr(settings, "environment", "production")
    monkeypatch.setattr(settings, "app_url", "http://health.example.com")

    with caplog.at_level(logging.WARNING):
        async with main.lifespan(main.app):
            pass
    assert "UNENCRYPTED" in caplog.text
