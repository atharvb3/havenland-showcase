"""Wind from the nearest NOAA station with hourly normals (US Climate Normals 1991-2020; no key).

NOAA's hourly normals (`normals-hourly-1991-2020`) exist for a few hundred first-order
stations, mostly airports. For each hour of a typical year they give the mean wind speed, the
share of calm, and the two most common directions (as compass octants) with how often each
blew. This adapter summarises the 8,760 hours:
- mean speed and calm share, for the year and each month;
- the prevailing direction: the octant most often first, weighted by how often it blew;
- a wind rose: per octant, the average share of hours it was one of the two most common
  directions. Directions outside the top two aren't in the normals, so the rose is a floor on
  how often wind comes from each side, not a full count.

The station is often some distance away, at an airport on open ground; wind on a sheltered
lot can be much lower, so its name and distance come with the numbers.
"""

import math

import httpx

from app.adapters.base import AdapterError, sourced
from app.adapters.noaa_normals import DATA, SEARCH, _get, _km, _num, station_name
from app.config import Settings
from app.models import Sourced, Wind, WindMonth

SOURCE = "NOAA NCEI U.S. Climate Normals 1991–2020 (hourly)"
HOURLY = "normals-hourly-1991-2020"
TYPES = [
    "HLY-WIND-AVGSPD",
    "HLY-WIND-PCTCLM",
    "HLY-WIND-1STDIR",
    "HLY-WIND-1STPCT",
    "HLY-WIND-2NDDIR",
    "HLY-WIND-2NDPCT",
]
OCTANTS = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"]  # NOAA direction codes 1-8
BOXES_DEG = (1.0, 2.5)  # about 110 km, then 275 km: hourly stations are sparse


def cache_params(_settings: Settings) -> str:
    return "v1"


def _octant(v: str | None) -> str | None:
    x = _num(v)
    return OCTANTS[int(x) - 1] if x is not None and 1 <= int(x) <= 8 else None


async def _nearest(client: httpx.AsyncClient, lat: float, lon: float):
    for deg in BOXES_DEG:
        dlon = deg / max(0.2, math.cos(math.radians(lat)))
        data = await _get(
            client,
            SEARCH,
            {
                "dataset": HOURLY,
                "bbox": f"{lat + deg:.3f},{lon - dlon:.3f},{lat - deg:.3f},{lon + dlon:.3f}",
                "dataTypes": "HLY-WIND-AVGSPD",
                "limit": 100,
            },
        )
        found = []
        for r in data.get("results", []) if isinstance(data, dict) else []:
            try:
                plon, plat = r["boundingPoints"][0]["coordinates"]
                st = r["stations"][0]
                found.append((_km(lat, lon, plat, plon), st["id"], st.get("name") or st["id"]))
            except (KeyError, IndexError, TypeError, ValueError):
                continue
        if found:
            return min(found)
    return None


def summarise(rows: list[dict]) -> tuple[dict, list[WindMonth]]:
    """Year and month summaries of the hourly rows (see the module docstring)."""
    rose = {o: 0.0 for o in OCTANTS}
    first = {o: 0.0 for o in OCTANTS}
    by_month: dict[int, dict] = {}
    speeds: list[float] = []
    calms: list[float] = []
    hours = 0
    for r in rows:
        try:
            month = int(str(r.get("DATE", ""))[:2])
        except ValueError:
            continue
        m = by_month.setdefault(month, {"speeds": [], "calms": [], "first": {}})
        hours += 1
        speed, calm = _num(r.get("HLY-WIND-AVGSPD")), _num(r.get("HLY-WIND-PCTCLM"))
        if speed is not None:
            speeds.append(speed)
            m["speeds"].append(speed)
        if calm is not None:
            calms.append(calm)
            m["calms"].append(calm)
        for d, p, top in (("1STDIR", "1STPCT", True), ("2NDDIR", "2NDPCT", False)):
            o, pct = _octant(r.get(f"HLY-WIND-{d}")), _num(r.get(f"HLY-WIND-{p}"))
            if o and pct is not None:
                rose[o] += pct
                if top:
                    first[o] += pct
                    m["first"][o] = m["first"].get(o, 0.0) + pct

    def mean(xs: list[float]) -> float | None:
        return round(sum(xs) / len(xs), 1) if xs else None

    months = [
        WindMonth(
            month=k,
            mean_mph=mean(v["speeds"]),
            calm_pct=mean(v["calms"]),
            prevailing=max(v["first"], key=v["first"].get) if v["first"] else None,
        )
        for k, v in sorted(by_month.items())
    ]
    year = {
        "mean_mph": mean(speeds),
        "calm_pct": mean(calms),
        "prevailing": max(first, key=first.get) if any(first.values()) else None,
        "rose": {o: round(v / hours, 1) if hours else 0.0 for o, v in rose.items()},
    }
    return year, months


async def fetch(client: httpx.AsyncClient, lat: float, lon: float, _settings: Settings) -> Sourced:
    near = await _nearest(client, lat, lon)
    if near is None:
        return sourced(
            None, SOURCE, note=f"No NOAA station with hourly wind normals within ~{BOXES_DEG[-1]}°"
        )
    km, sid, name = near
    rows = await _get(
        client,
        DATA,
        {
            "dataset": HOURLY,
            "stations": sid,
            "dataTypes": ",".join(TYPES),
            # The normals are a typical year; the service wants a date range to return it.
            "startDate": "2010-01-01",
            "endDate": "2010-12-31",
            "format": "json",
        },
    )
    if not isinstance(rows, list):
        raise AdapterError(f"NOAA NCEI sent an unexpected answer: {str(rows)[:200]}")
    if not rows:
        return sourced(None, SOURCE, note=f"No hourly wind normals for station {sid}")
    year, months = summarise(rows)
    wind = Wind(
        station=station_name(name),
        station_id=sid,
        station_km=round(km, 1),
        months=months,
        **year,
    )
    note = (
        f"Station {wind.station} ({sid}), {wind.station_km:g} km away. Hourly normals, "
        "1991–2020, measured at the station's anemometer (usually 10 m up on open ground at "
        "an airport); a sheltered lot sees less wind. The rose counts each hour's two most "
        "common directions only, so it's a floor on how often wind comes from each side."
    )
    return sourced(wind, SOURCE, note=note)
