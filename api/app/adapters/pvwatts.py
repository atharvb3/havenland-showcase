"""Solar yield from NREL PVWatts v8 (free key; DEMO_KEY works for light testing)."""

import httpx

from app.adapters.base import AdapterError, check, json_of, sourced
from app.config import Settings
from app.models import Solar, Sourced

SOURCE = "NREL PVWatts v8"
LOSSES_PCT = 14.08  # PVWatts default system losses


def cache_params(
    _settings: Settings,
    kw: float = 10,
    tilt: float | None = None,
    azimuth: float | None = None,
    roof: bool = False,
) -> str:
    face = "" if tilt is None or azimuth is None else f"|t={tilt:g}|a={azimuth:g}|r={int(roof)}"
    return f"kw={kw:g}{face}"


def _geometry(lat: float) -> tuple[float, int]:
    """Fixed tilt equal to latitude (capped), facing the equator."""
    return round(min(abs(lat), 60), 1), 180 if lat >= 0 else 0


async def fetch(
    client: httpx.AsyncClient,
    lat: float,
    lon: float,
    settings: Settings,
    kw: float = 10,
    tilt: float | None = None,
    azimuth: float | None = None,
    roof: bool = False,
) -> Sourced:
    """A ground rack at the latitude's tilt facing the equator, or a given face: its tilt and
    azimuth (degrees clockwise from north), flush on a roof (array type 1) when `roof`."""
    if tilt is None or azimuth is None:
        tilt, azimuth = _geometry(lat)
        roof = False
    params = {
        "api_key": settings.nrel_api_key or "DEMO_KEY",
        "lat": lat,
        "lon": lon,
        "system_capacity": kw,
        "module_type": 0,
        "losses": LOSSES_PCT,
        "array_type": 1 if roof else 0,
        "tilt": tilt,
        "azimuth": azimuth,
    }
    res = await client.get(f"{settings.nrel_api_base}/api/pvwatts/v8.json", params=params)
    if res.status_code == 429 and not settings.nrel_api_key:
        raise AdapterError("NREL DEMO_KEY rate limit reached; add a free NREL_API_KEY to .env")
    data = json_of(check(res, "PVWatts"), "PVWatts")
    if data.get("errors"):
        return sourced(None, SOURCE, note="PVWatts: " + "; ".join(data["errors"])[:300])
    out = data.get("outputs") or {}
    try:
        solar = Solar(
            system_kw=kw,
            annual_kwh=round(float(out["ac_annual"])),
            monthly_kwh=[round(float(m)) for m in out["ac_monthly"]],
            capacity_factor=round(float(out["capacity_factor"]), 1),
        )
    except (KeyError, TypeError, ValueError) as err:
        raise AdapterError(f"PVWatts response missing outputs: {str(out)[:200]}") from err
    station = data.get("station_info") or {}
    weather = station.get("weather_data_source", "NSRDB")
    dist_km = (station.get("distance") or 0) / 1000
    facing = {180: "south", 0: "north"}.get(azimuth, f"{azimuth:g}° from north")
    mount = "flush on the roof" if roof else "fixed open rack"
    note = (
        f"{kw:g} kW DC, {mount}, tilt {tilt:g}°, facing {facing}, {LOSSES_PCT:g}% losses. "
        f"Weather: {weather}, {dist_km:.1f} km from the point. AC output."
    )
    return sourced(solar, SOURCE, unit="kWh/yr (AC)", note=note)
