"""A running model pull is held on to: asyncio alone keeps only a weak reference to it."""
import asyncio
import types

import main


def test_a_running_pull_is_referenced_until_it_ends(monkeypatch):
    monkeypatch.setattr(main, "_model_allowed", lambda name: True)
    monkeypatch.setattr(main, "get_backend", lambda: types.SimpleNamespace(supports_pull=True, name="fake"))
    monkeypatch.setattr(main, "_sync_pull", lambda model: None)
    monkeypatch.setattr(main, "_pull_status", {})

    async def run():
        await main.pull_model(main.PullRequest(model="gemma4"))
        assert len(main._pull_tasks) == 1
        await asyncio.gather(*main._pull_tasks)
        await asyncio.sleep(0)  # the done callback
        assert not main._pull_tasks

    asyncio.run(run())
