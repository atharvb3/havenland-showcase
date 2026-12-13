"""Growing season from the nearest NOAA weather station (US Climate Normals 1991-2020; no key).

NOAA NCEI's data services (www.ncei.noaa.gov/access/services):
- search: stations with annual normals that include frost dates, in a box around the point;
- data, `normals-annualseasonal-1991-2020`: the median (50% probability) dates of the last
  spring and first fall 32 °F, the median days between them, and the last spring 28 °F (a hard
  freeze), for the few nearest stations; the nearest one that has them is used;
- data, `normals-monthly-1991-2020`: the same station's monthly mean temperature,
  precipitation, snowfall and degree days, for the year-round balance of a layout;
- data, `global-summary-of-the-year`: that station's coldest temperature each year (EMNT),
  1991-2020. Their average is how the USDA defines a Plant Hardiness Zone (the official map
  interpolates the same kind of station records with PRISM, so it can differ off-station).

A station can be some way off, and higher or lower than the site, so its name, distance and
elevation always come with the numbers. Searches ±BOX_DEG, then ±WIDE_DEG when that's empty.
"""

import math
import re

import httpx

from app.adapters.base import AdapterError, Uncacheable, check, json_of, sourced
from app.config import Settings
from app.models import Growing, MonthNormal, Sourced

SOURCE = "NOAA NCEI U.S. Climate Normals 1991–2020"
SEARCH = "https://www.ncei.noaa.gov/access/services/search/v1/data"
DATA = "https://www.ncei.noaa.gov/access/services/data/v1"
NORMALS = "normals-annualseasonal-1991-2020"
LAST = "ANN-TMIN-PRBLST-T32FP50"
FIRST = "ANN-TMIN-PRBFST-T32FP50"
SEASON = "ANN-TMIN-PRBGSL-T32FP50"
HARD = "ANN-TMIN-PRBLST-T28FP50"
HDD = "ANN-HTDD-NORMAL"  # heating degree days, base 65 °F
CDD = "ANN-CLDD-NORMAL"  # cooling degree days, base 65 °F
MONTHLY = "normals-monthly-1991-2020"
MONTHLY_TYPES = {
    "tavg_f": "MLY-TAVG-NORMAL",
    "precip_in": "MLY-PRCP-NORMAL",
    "snow_in": "MLY-SNOW-NORMAL",
    "heating_degree_days": "MLY-HTDD-NORMAL",
    "cooling_degree_days": "MLY-CLDD-NORMAL",
}
BOX_DEG = 0.6  # about 65 km
WIDE_DEG = 1.5
CANDIDATES = 5
MIN_YEARS = 10  # yearly minimums needed for a hardiness zone
TIMEOUT_S = 30.0
M_PER_DEG = 111_320


def cache_params(_settings: Settings) -> str:
    return "v3"  # v2: degree days; v3: monthly normals


def hardiness_zone(extreme_min_f: float) -> str:
    """USDA Plant Hardiness zone for an average annual extreme minimum: zone 1 starts at
    -60 °F, each zone spans 10 °F, split into a (the colder 5 °F) and b."""
    n = min(13, max(1, math.floor((extreme_min_f + 60) / 10) + 1))
    lower = -60 + (n - 1) * 10
    return f"{n}{'a' if extreme_min_f < lower + 5 else 'b'}"


def _km(lat: float, lon: float, plat: float, plon: float) -> float:
    dx = (plon - lon) * M_PER_DEG * math.cos(math.radians(lat))
    dy = (plat - lat) * M_PER_DEG
    return math.hypot(dx, dy) / 1000


def station_name(raw: str) -> str:
    """'PRESCOTT LOVE FLD, AZ US' -> 'Prescott Love Fld, AZ'."""
    place, _, rest = raw.strip().partition(",")
    state = rest.split()[0] if rest.split() else ""
    compass = {"N", "S", "E", "W", "NE", "NW", "SE", "SW", "NNE", "ENE", "ESE", "SSE"}
    compass |= {"SSW", "WSW", "WNW", "NNW"}
    keep = lambda w: w in compass or any(c.isdigit() for c in w)  # noqa: E731 (4, USC00021614)
    words = " ".join(w if keep(w) else w.capitalize() for w in place.split())
    return f"{words}, {state}" if state else words


# NOAA normals flag codes: -4444 "no occurrence" (e.g. no 32 °F night in a typical year),
# -5555, -6666, -7777, -8888, -9999: not computed, insufficient data, or missing.
NEVER = -4444
FLAGS = {-4444, -5555, -6666, -7777, -8888, -9999}


def _date(v: str | None) -> str | None:
    """'   04/30' -> '04-30'; NOAA's flag codes -> None."""
    m = re.fullmatch(r"\s*(\d{2})/(\d{2})\s*", v or "")
    return f"{m[1]}-{m[2]}" if m else None


def _num(v: str | None) -> float | None:
    try:
        x = float(v)  # type: ignore[arg-type]
    except (TypeError, ValueError):
        return None
    return None if round(x) in FLAGS else x


def _never(v: str | None) -> bool:
    """The flag for 'doesn't happen': frost-free in a typical year."""
    try:
        return round(float(v)) == NEVER  # type: ignore[arg-type]
    except (TypeError, ValueError):
        return False


async def _get(client: httpx.AsyncClient, url: str, params: dict):
    return json_of(check(await client.get(url, params=params), "NOAA NCEI"), "NOAA NCEI")


async def _stations(client: httpx.AsyncClient, lat: float, lon: float, deg: float):
    dlon = deg / max(0.2, math.cos(math.radians(lat)))
    data = await _get(
        client,
        SEARCH,
        {
            "dataset": NORMALS,
            # north, west, south, east
            "bbox": f"{lat + deg:.3f},{lon - dlon:.3f},{lat - deg:.3f},{lon + dlon:.3f}",
            "dataTypes": LAST,
            "limit": 100,
        },
    )
    out = []
    for r in data.get("results", []) if isinstance(data, dict) else []:
        try:
            plon, plat = r["boundingPoints"][0]["coordinates"]
            st = r["stations"][0]
            out.append((_km(lat, lon, plat, plon), st["id"], st.get("name") or st["id"]))
        except (KeyError, IndexError, TypeError, ValueError):
            continue
    return sorted(out)


async def _monthly(client: httpx.AsyncClient, sid: str) -> list[MonthNormal] | None:
    """The station's twelve monthly normals, or None when NOAA has none for it."""
    rows = await _get(
        client,
        DATA,
        {
            "dataset": MONTHLY,
            "stations": sid,
            "dataTypes": ",".join(MONTHLY_TYPES.values()),
            "format": "json",
        },
    )
    months = []
    for r in rows if isinstance(rows, list) else []:
        try:
            month = int(str(r.get("DATE", "")).strip()[-2:])
        except ValueError:
            continue
        if 1 <= month <= 12:
            months.append(
                MonthNormal(month=month, **{k: _num(r.get(t)) for k, t in MONTHLY_TYPES.items()})
            )
    months.sort(key=lambda m: m.month)
    return months if [m.month for m in months] == list(range(1, 13)) else None


async def fetch(
    client: httpx.AsyncClient, lat: float, lon: float, _settings: Settings
) -> Sourced | Uncacheable:
    found = await _stations(client, lat, lon, BOX_DEG) or await _stations(
        client, lat, lon, WIDE_DEG
    )
    if not found:
        return sourced(
            None, SOURCE, note=f"No NOAA station with frost normals within ~{WIDE_DEG}° of here"
        )
    near = found[:CANDIDATES]
    rows = await _get(
        client,
        DATA,
        {
            "dataset": NORMALS,
            "stations": ",".join(s[1] for s in near),
            "dataTypes": ",".join([LAST, FIRST, SEASON, HARD, HDD, CDD]),
            "includeStationName": "true",
            "includeStationLocation": "1",
            "format": "json",
        },
    )
    if not isinstance(rows, list):
        raise AdapterError(f"NOAA NCEI sent an unexpected answer: {str(rows)[:200]}")
    by_id = {r.get("STATION"): r for r in rows if isinstance(r, dict)}
    # The nearest station with frost-date normals, or one that's frost-free most years.
    pick = next(
        (
            (km, sid)
            for km, sid, _ in near
            if _date(by_id.get(sid, {}).get(LAST)) or _never(by_id.get(sid, {}).get(LAST))
        ),
        None,
    )
    if pick is None:
        return sourced(None, SOURCE, note="The nearest NOAA stations have no frost-date normals")
    km, sid = pick
    row = by_id[sid]

    years = await _get(
        client,
        DATA,
        {
            "dataset": "global-summary-of-the-year",
            "stations": sid,
            "startDate": "1991-01-01",
            "endDate": "2020-12-31",
            "dataTypes": "EMNT",
            "units": "standard",
            "format": "json",
        },
    )
    minima = (
        [x for x in (_num(y.get("EMNT")) for y in years if isinstance(y, dict)) if x is not None]
        if isinstance(years, list)
        else []
    )
    extreme = round(sum(minima) / len(minima), 1) if len(minima) >= MIN_YEARS else None
    try:
        monthly, monthly_failed = await _monthly(client, sid), False
    except (AdapterError, httpx.HTTPError):
        monthly, monthly_failed = None, True
    season = _num(row.get(SEASON))
    frost_free_year = _never(row.get(LAST))

    growing = Growing(
        station=station_name(row.get("NAME") or sid),
        station_id=sid,
        station_km=round(km, 1),
        station_elevation_m=_num(row.get("ELEVATION")),
        last_spring_frost=_date(row.get(LAST)),
        first_fall_frost=_date(row.get(FIRST)),
        frost_free_days=365 if frost_free_year else round(season) if season is not None else None,
        last_hard_freeze=_date(row.get(HARD)),
        extreme_min_f=extreme,
        extreme_min_years=len(minima),
        hardiness_zone=hardiness_zone(extreme) if extreme is not None else None,
        heating_degree_days=_num(row.get(HDD)),
        cooling_degree_days=_num(row.get(CDD)),
        monthly=monthly,
    )
    note = (
        f"Station {growing.station} ({sid}), {growing.station_km:g} km away"
        + (
            f" at {growing.station_elevation_m:,.0f} m"
            if growing.station_elevation_m is not None
            else ""
        )
        + ". Frost dates are 1991–2020 medians: half of years see a later last spring 32 °F "
        "(or an earlier first fall one). The hardiness zone averages the station's coldest "
        f"night of each year ({len(minima)} years of 1991–2020 on record), the USDA's "
        "definition; a site higher or lower than the station, or in a cold hollow, can differ. "
        "Degree days are the 1991–2020 normals, base 65 °F."
    )
    if frost_free_year:
        note += " In a typical year this station has no night at or below 32 °F."
    if extreme is None:
        note += f" Too few yearly minimums on record (<{MIN_YEARS}) for a hardiness zone."
    if monthly is None:
        note += (
            " Monthly normals didn't load; reload to retry."
            if monthly_failed
            else " NOAA has no monthly normals for this station."
        )
    result = sourced(growing, SOURCE, note=note)
    return Uncacheable(result) if monthly_failed else result
