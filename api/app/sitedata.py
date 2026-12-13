"""Runs every adapter for a point concurrently, through the cache, and assembles SiteData."""

import asyncio
import logging
from types import ModuleType

import httpx

from app.adapters import (
    cmra,
    frost,
    groundwater,
    hazards,
    noaa_normals,
    openmeteo,
    opentopo,
    osm,
    pvwatts,
    radon,
    seismic,
    soil_frost,
    ssurgo,
    usgs,
    wind,
)
from app.adapters.base import AdapterError, Uncacheable, sourced
from app.cache import ResponseCache, cache_key
from app.config import Settings
from app.models import SiteData, Sourced

log = logging.getLogger("havenland.sitedata")

ADAPTERS: dict[str, ModuleType] = {
    "elevation_m": usgs,
    "slope": opentopo,
    "soil": ssurgo,
    "solar_10kw": pvwatts,
    "climate_10yr": openmeteo,
    "nearby": osm,
    "hazards": hazards,
    "groundwater": groundwater,
    "growing": noaa_normals,
    "future": cmra,
    "wind": wind,
    "seismic": seismic,
    "radon": radon,
    "frost": frost,
    "soil_frost": soil_frost,
}


async def run_adapter(
    adapter: ModuleType,
    lat: float,
    lon: float,
    *,
    client: httpx.AsyncClient,
    cache: ResponseCache,
    settings: Settings,
    refresh: bool = False,
    **kwargs,
) -> Sourced:
    """Cached adapter call. Failures come back as value=None with the reason, and aren't cached."""
    # Adapters on a coarse grid (climate) expose snap() so nearby points share a cache entry.
    snap = getattr(adapter, "snap", lambda v: v)
    key = cache_key(
        adapter.__name__.rsplit(".", 1)[-1],
        snap(lat),
        snap(lon),
        adapter.cache_params(settings, **kwargs),
    )
    if not refresh and (hit := cache.get(key)) is not None:
        return Sourced.model_validate(hit)
    # Single flight: requests for the same answer while one is on its way share it, so a
    # burst of loads makes one upstream call (and spends one unit of a rate limit).
    if (pending := _inflight.get(key)) is not None:
        return await asyncio.shield(pending)
    task = asyncio.ensure_future(
        _fetch(adapter, lat, lon, key, client=client, cache=cache, settings=settings, **kwargs)
    )
    _inflight[key] = task
    try:
        return await asyncio.shield(task)
    finally:
        if task.done():
            _inflight.pop(key, None)
        else:
            task.add_done_callback(lambda _: _inflight.pop(key, None))


_inflight: dict[str, asyncio.Future] = {}


def reason(err: Exception) -> str:
    """An upstream failure in a line a person can read: the first line, without a raw body."""
    text = (str(err) or type(err).__name__).strip().splitlines()[0]
    text = text.rstrip(" :.")
    return text if len(text) <= 160 else text[:157].rstrip() + "…"


async def _fetch(
    adapter: ModuleType,
    lat: float,
    lon: float,
    key: str,
    *,
    client: httpx.AsyncClient,
    cache: ResponseCache,
    settings: Settings,
    **kwargs,
) -> Sourced:
    timeout = getattr(adapter, "TIMEOUT_S", settings.adapter_timeout_s)
    try:
        result = await asyncio.wait_for(
            adapter.fetch(client, lat, lon, settings, **kwargs), timeout
        )
    except TimeoutError:
        return sourced(None, adapter.SOURCE, note=f"Timed out after {timeout:g} s; reload to retry")
    except (AdapterError, httpx.HTTPError) as err:
        log.warning("%s failed for %s,%s: %s", adapter.__name__, lat, lon, err)
        return sourced(None, adapter.SOURCE, note=f"Unavailable right now: {reason(err)}")
    except Exception:
        # A bug in one adapter must not take down the whole Site Card.
        log.exception("%s crashed for %s,%s", adapter.__name__, lat, lon)
        return sourced(None, adapter.SOURCE, note="Internal error in this data adapter (logged)")
    if isinstance(result, Uncacheable):
        return result.result
    cache.set(key, result.model_dump())
    return result


async def get_field(
    field: str,
    lat: float,
    lon: float,
    *,
    client: httpx.AsyncClient,
    cache: ResponseCache,
    settings: Settings,
    refresh: bool = False,
) -> Sourced:
    """One SiteData field, so the Site Card can fill in as each source answers."""
    return await run_adapter(
        ADAPTERS[field], lat, lon, client=client, cache=cache, settings=settings, refresh=refresh
    )


async def get_site_data(
    lat: float,
    lon: float,
    *,
    site_id: str | None,
    client: httpx.AsyncClient,
    cache: ResponseCache,
    settings: Settings,
    refresh: bool = False,
) -> SiteData:
    names = list(ADAPTERS)
    results = await asyncio.gather(
        *(
            run_adapter(
                ADAPTERS[n],
                lat,
                lon,
                client=client,
                cache=cache,
                settings=settings,
                refresh=refresh,
            )
            for n in names
        )
    )
    fields = {n: r.model_dump() for n, r in zip(names, results, strict=True)}
    return SiteData(site_id=site_id, lat=lat, lon=lon, **fields)
