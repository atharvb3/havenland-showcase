"""The typical year's weather hour by hour, from NREL PVWatts v8 (timeframe=hourly): the
outdoor temperature and the sun (beam normal and diffuse horizontal irradiance) PVWatts reads
from the NSRDB typical meteorological year at the site. For cooling loads: the web app works
out the sun on each wall and window from these and the sun's position.

The same request as app.adapters.pvwatts_hourly (a 1 kW reference system); only the weather
outputs are kept. Hours are local standard time at the station (`tz`), from Jan 1 00:00.
"""

import httpx

from app.adapters.base import AdapterError, check, json_of, sourced
from app.adapters.pvwatts import LOSSES_PCT, _geometry
from app.config import Settings
from app.models import HourlyWeather, Sourced

SOURCE = "NREL PVWatts v8 (hourly typical-year weather, NSRDB)"
HOURS = 8760


def cache_params(_settings: Settings) -> str:
    return "v1"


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
    out = data.get("outputs") or {}
    station = data.get("station_info") or {}
    series = {k: out.get(k) for k in ("tamb", "dn", "df")}
    if station.get("tz") is None or any(
        not isinstance(v, list) or len(v) != HOURS for v in series.values()
    ):
        raise AdapterError("PVWatts hourly weather is incomplete")
    value = HourlyWeather(
        tz=float(station["tz"]),
        tamb_c=[round(float(t), 1) for t in series["tamb"]],
        dni_wm2=[max(0, round(float(w))) for w in series["dn"]],
        dhi_wm2=[max(0, round(float(w))) for w in series["df"]],
    )
    elev = station.get("elev")
    note = (
        f"{station.get('weather_data_source', 'NSRDB')} typical year at "
        f"{station.get('lat', lat):.2f}, {station.get('lon', lon):.2f}"
        f"{f' ({float(elev):.0f} m)' if isinstance(elev, int | float) else ''}; "
        f"local standard time (UTC{float(station['tz']):+g})."
    )
    return sourced(value, SOURCE, unit="°C, W/m²", note=note)
