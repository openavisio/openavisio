"""The background log tasks end as cancelled, not as if they had finished on their own."""
import asyncio

import pytest

from app.core.log_handler import start_db_flush_task


async def test_the_flush_task_passes_its_cancellation_on():
    task = asyncio.create_task(start_db_flush_task(None))
    await asyncio.sleep(0)
    task.cancel()
    with pytest.raises(asyncio.CancelledError):
        await task
    assert task.cancelled()
