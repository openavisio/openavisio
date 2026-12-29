"""The per-IP limits key on the address Caddy vouches for, not on one the visitor sends."""

import pytest
from httpx import AsyncClient

LOGIN = {"email": "nobody@test.com", "password": "wrong"}


@pytest.fixture
def ip_keys(monkeypatch) -> list[str]:
    keys: list[str] = []

    async def record(key: str, limit: int, window_seconds: int) -> None:
        if key.startswith("rl:login:ip:"):
            keys.append(key)

    monkeypatch.setattr("app.routers.auth.enforce", record)
    return keys


async def test_a_forged_forwarded_for_does_not_change_the_key(client: AsyncClient, ip_keys: list[str]):
    await client.post("/api/auth/login", json=LOGIN)
    await client.post("/api/auth/login", json=LOGIN, headers={"X-Forwarded-For": "6.6.6.6"})
    await client.post("/api/auth/login", json=LOGIN, headers={"X-Forwarded-For": "7.7.7.7, 203.0.113.9"})
    assert len(ip_keys) == 3
    assert len(set(ip_keys)) == 1


async def test_the_key_is_the_address_caddy_set(client: AsyncClient, ip_keys: list[str]):
    await client.post("/api/auth/login", json=LOGIN,
                      headers={"X-Real-IP": "203.0.113.9", "X-Forwarded-For": "6.6.6.6"})
    assert ip_keys == ["rl:login:ip:203.0.113.9"]
