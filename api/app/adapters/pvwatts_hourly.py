"""Solar output hour by hour for a typical year, from NREL PVWatts v8 (timeframe=hourly).

The same system as app.adapters.pvwatts (fixed tilt at latitude, facing the equator, default
losses), at 1 kW DC: callers scale by the placed kW, as PVWatts output scales linearly. Hours
are local standard time at the weather station (`tz`, hours from UTC), from Jan 1 00:00.
"""

import httpx

from app.adapters.base import AdapterError, check, json_of, sourced
from app.adapters.pvwatts import LOSSES_PCT, _geometry
from app.config import Settings
from app.models import HourlySolar, Sourced

SOURCE = "NREL PVWatts v8 (hourly, typical year)"
HOURS = 8760


def cache_params(_settings: Settings) -> str:
    return "kw=1"


async def fetch(client: httpx.AsyncClient, lat: float, lon: float, settings: Settings) -> Sourced:
    tilt, azimuth = _geometry(lat)
    params = {
        "api_key": settings.nrel_api_key or "DEMO_KEY",
        "lat": lat,
        "lon": lon,
        "system_capacity": 1,
        "module_type": 0,
        "losses": LOSSES_PCT,
        "array_type": 0,
        "tilt": tilt,
        "azimuth": azimuth,
        "timeframe": "hourly",
    }
    res = await client.get(f"{settings.nrel_api_base}/api/pvwatts/v8.json", params=params)
    if res.status_code == 429 and not settings.nrel_api_key:
        raise AdapterError("NREL DEMO_KEY rate limit reached; add a free NREL_API_KEY to .env")
    data = json_of(check(res, "PVWatts"), "PVWatts")
    if data.get("errors"):
        return sourced(None, SOURCE, note="PVWatts: " + "; ".join(data["errors"])[:300])
    ac = (data.get("outputs") or {}).get("ac")
    station = data.get("station_info") or {}
    if not isinstance(ac, list) or len(ac) != HOURS or station.get("tz") is None:
        raise AdapterError(f"PVWatts hourly answer is incomplete ({len(ac or [])} hours)")
    value = HourlySolar(
        tz=float(station["tz"]),
        kwh_per_kw=[round(max(0.0, float(w)) / 1000, 4) for w in ac],
    )
    facing = "south" if azimuth == 180 else "north"
    note = (
        f"Per kW DC, fixed open rack, tilt {tilt:g}°, facing {facing}, {LOSSES_PCT:g}% losses; "
        f"{station.get('weather_data_source', 'NSRDB')} typical year, local standard time "
        f"(UTC{float(station['tz']):+g})."
    )
    return sourced(value, SOURCE, unit="kWh AC per kW per hour", note=note)
