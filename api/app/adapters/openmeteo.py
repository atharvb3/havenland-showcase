"""10-year climate normals from the Open-Meteo Historical Weather API (ERA5; CC BY 4.0)."""

from datetime import date

import httpx
import numpy as np

from app.adapters.base import AdapterError, check, json_of, sourced
from app.config import Settings
from app.models import Climate, Sourced

SOURCE = "Open-Meteo Historical Weather API (ERA5)"
URL = "https://archive-api.open-meteo.com/v1/archive"
YEARS = 10
GRID_DEG = 0.1
DAILY = (
    "temperature_2m_min",
    "temperature_2m_max",
    "precipitation_sum",
    "et0_fao_evapotranspiration",
)


def period(today: date | None = None) -> tuple[int, int]:
    """The last 10 complete calendar years."""
    end = (today or date.today()).year - 1
    return end - YEARS + 1, end


def cache_params(_settings: Settings) -> str:
    start, end = period()
    return f"{start}-{end}|et0|afi"  # v3: with the air freezing index


def _floats(values: list) -> np.ndarray:
    return np.array([np.nan if v is None else v for v in values], dtype=float)


def snap(v: float) -> float:
    """ERA5 is gridded (~9-25 km), so requests snap to 0.1° and nearby clicks share one answer.
    That matters: Open-Meteo counts a 10-year request as many calls against its free limits."""
    return round(round(v / GRID_DEG) * GRID_DEG, 4)


def _monthly(times: list[str], values: np.ndarray) -> list[float] | None:
    """Each calendar month's average total: the mean daily value times its days."""
    if len(times) != len(values) or not len(values):
        return None
    months = np.array([int(t[5:7]) for t in times])
    out = []
    for m in range(1, 13):
        days = values[months == m]
        if not np.count_nonzero(~np.isnan(days)):
            return None
        span = {2: 28.25, 4: 30, 6: 30, 9: 30, 11: 30}.get(m, 31)
        out.append(round(float(np.nanmean(days)) * span, 1))
    return out


def freezing_index(times: list[str], tmin_c: np.ndarray, tmax_c: np.ndarray):
    """Air freezing index per full winter (July 1 to June 30): the running sum of (daily mean
    − 32 °F), and the winter's index is its highest point less the lowest that follows it (the
    standard definition, e.g. ASCE 32-01). Daily mean = (low + high) / 2. Returns (average,
    coldest, winters), or None without a full winter."""
    if len(times) != len(tmin_c) or not len(times):
        return None
    mean_f = (tmin_c + tmax_c) / 2 * 9 / 5 + 32
    season = np.array([int(t[:4]) - (1 if int(t[5:7]) < 7 else 0) for t in times])
    out = []
    for s in np.unique(season):
        days = mean_f[season == s]
        first = times[int(np.argmax(season == s))]
        if len(days) < 365 or first[5:] != "07-01" or np.isnan(days).sum() > 10:
            continue
        run = np.cumsum(np.nan_to_num(days - 32, nan=0.0))
        peak_before = np.maximum.accumulate(np.concatenate([[0.0], run]))[1:]
        out.append(float(np.max(peak_before - run)))
    if not out:
        return None
    return round(float(np.mean(out))), round(max(out)), len(out)


async def fetch(client: httpx.AsyncClient, lat: float, lon: float, _settings: Settings) -> Sourced:
    start, end = period()
    params = {
        "latitude": snap(lat),
        "longitude": snap(lon),
        "start_date": f"{start}-01-01",
        "end_date": f"{end}-12-31",
        "daily": ",".join(DAILY),
        "timezone": "auto",
    }
    data = json_of(check(await client.get(URL, params=params), "Open-Meteo"), "Open-Meteo")
    daily = data.get("daily")
    if not daily:
        raise AdapterError(f"Open-Meteo returned no daily data: {data.get('reason', '')}")
    tmin = _floats(daily["temperature_2m_min"])
    tmax = _floats(daily["temperature_2m_max"])
    precip = _floats(daily["precipitation_sum"])
    valid_days = int(np.count_nonzero(~np.isnan(tmin)))
    if valid_days < 365:
        return sourced(None, SOURCE, note="Not enough historical weather data for this point")
    years = valid_days / 365.25
    et0 = (
        _floats(daily["et0_fao_evapotranspiration"])
        if "et0_fao_evapotranspiration" in daily
        else None
    )
    afi = freezing_index(daily.get("time") or [], tmin, tmax)
    climate = Climate(
        freezing_index_f_days=afi[0] if afi else None,
        freezing_index_max_f_days=afi[1] if afi else None,
        freezing_winters=afi[2] if afi else None,
        et0_mm_month=_monthly(daily.get("time") or [], et0) if et0 is not None else None,
        precip_mm_month=_monthly(daily.get("time") or [], precip),
        tmin_c=round(float(np.nanmean(tmin)), 1),
        tmax_c=round(float(np.nanmean(tmax)), 1),
        precip_mm_yr=round(float(np.nanmean(precip)) * 365.25),
        frost_days_yr=round(float(np.count_nonzero(tmin < 0)) / years, 1),
        years=f"{start}–{end}",
    )
    note = (
        f"Daily ERA5 reanalysis {start}–{end} for the grid cell at "
        f"{data.get('latitude', lat):.2f}, {data.get('longitude', lon):.2f}. "
        "tmin/tmax are the average daily low and high; a frost day has a low below 0 °C. "
        "Evapotranspiration is FAO-56 reference (short grass), from ERA5. "
        "The air freezing index is each full winter's (July-June) largest run of °F-days below "
        "32 °F, from the daily mean of the low and high. "
        "Weather data by Open-Meteo.com (CC BY 4.0)."
    )
    return sourced(climate, SOURCE, note=note)
