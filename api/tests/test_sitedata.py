"""run_adapter: one upstream call per answer, however many ask at once; readable failures."""

import asyncio
from types import SimpleNamespace

import httpx

from app import sitedata
from app.adapters.base import AdapterError, sourced
from app.cache import ResponseCache


def adapter(calls: list, fail: Exception | None = None):
    async def fetch(client, lat, lon, settings):
        calls.append((lat, lon))
        await asyncio.sleep(0.05)
        if fail:
            raise fail
        return sourced(42, "Test source")

    return SimpleNamespace(
        __name__="app.adapters.fake",
        SOURCE="Test source",
        fetch=fetch,
        cache_params=lambda settings: "",
    )


async def test_concurrent_requests_share_one_upstream_call(tmp_path, settings):
    calls: list = []
    fake = adapter(calls)
    cache = ResponseCache(tmp_path / "c.sqlite")
    async with httpx.AsyncClient() as client:
        results = await asyncio.gather(
            *(
                sitedata.run_adapter(
                    fake, 34.5, -112.4, client=client, cache=cache, settings=settings
                )
                for _ in range(5)
            )
        )
    assert len(calls) == 1
    assert {r.value for r in results} == {42}
    assert sitedata._inflight == {}


async def test_a_failure_note_is_one_readable_line(tmp_path, settings):
    calls: list = []
    raw = AdapterError("USGS EPQS sent a response that isn't JSON: 'Call failed.\n<html>…")
    fake = adapter(calls, fail=raw)
    cache = ResponseCache(tmp_path / "c.sqlite")
    async with httpx.AsyncClient() as client:
        r = await sitedata.run_adapter(fake, 1, 2, client=client, cache=cache, settings=settings)
    assert r.value is None and "\n" not in r.note and "<html>" not in r.note
    assert sitedata.reason(AdapterError("Overpass unavailable: ")) == "Overpass unavailable"
    assert len(sitedata.reason(AdapterError("x" * 500))) <= 160
