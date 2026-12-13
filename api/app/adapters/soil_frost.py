"""How deep the soil has gone below freezing, measured, at the nearest NRCS soil-temperature
stations (SCAN and SNOTEL).

NRCS's Air and Water Database (AWDB REST, no key, US government work) gives each station's daily
mean soil temperature at 2, 4, 8, 20 and 40 inches. For each winter (November to April, named by
its spring) the deepest sensor whose daily mean went below 32 °F, with every sensor above it
below 32 °F too, and the next sensor down that stayed at or above 32 °F, bracket how deep the
ground froze: "below freezing to at least 8 in, not to 20 in". A sensor counts in a winter only
with 90% of its days; a station only with three such winters.

Measured at the station, not the site: snow, sod, soil and height all change it. Snow-covered
mountain stations (SNOTEL) often sit at 32 °F all winter under the snow. The site card uses a
station only within 300 m of the site's height; that choice is made in the web app, which knows
the site's elevation. This isn't the code frost line: the building department sets that.
"""

import json
import time
from collections import defaultdict
from datetime import UTC, datetime

import httpx

from app.adapters import frost_reports
from app.adapters.base import USER_AGENT, AdapterError, Uncacheable, check, json_of, sourced
from app.adapters.frost import km
from app.config import Settings
from app.models import SoilFrost, SoilFrostStation, SoilFrostWinter, Sourced

SOURCE = "USDA NRCS Air and Water Database (SCAN and SNOTEL soil temperature)"
BASE = "https://wcc.sc.egov.usda.gov/awdbRestApi/services/v1"
NETWORKS = {"SCAN": "SCAN", "SNTL": "SNOTEL", "SNTLT": "SNOLITE"}
MAX_KM = 50.0
MAX_STATIONS = 3
FIRST_DAY = "1999-10-01"  # SCAN's soil records begin about then
MAX_AGE_S = 30 * 86400  # the station lists
WINTER = (11, 12, 1, 2, 3, 4)
MIN_SHARE = 0.9  # of a winter's days, for a sensor to count that winter
MIN_WINTERS = 3
FREEZING_F = 32
TIMEOUT_S = 60


def cache_params(_settings: Settings) -> str:
    return "v2"


async def _stations(client: httpx.AsyncClient, settings: Settings, network: str) -> list[dict]:
    """A network's stations, past and present, kept in data/awdb/ for a month."""
    folder = settings.data_dir / "awdb"
    path = folder / f"stations-{network}.json"
    if not path.exists() or time.time() - path.stat().st_mtime > MAX_AGE_S:
        res = check(
            await client.get(
                f"{BASE}/stations",
                params={"stationTriplets": f"*:*:{network}", "activeOnly": "false"},
                headers={"User-Agent": USER_AGENT},
                timeout=TIMEOUT_S,
            ),
            "NRCS AWDB",
        )
        rows = json_of(res, "NRCS AWDB")
        if not isinstance(rows, list):
            raise AdapterError("NRCS AWDB's station list wasn't a list")
        folder.mkdir(parents=True, exist_ok=True)
        path.write_text(json.dumps(rows), encoding="utf-8")
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError) as err:
        raise AdapterError(f"NRCS AWDB's station list unreadable: {err}") from err


def nearby(stations: list[dict], lat: float, lon: float) -> list[tuple[float, dict]]:
    out = []
    for s in stations:
        try:
            d = km(lat, lon, float(s["latitude"]), float(s["longitude"]))
        except (KeyError, TypeError, ValueError):
            continue
        if d <= MAX_KM:
            out.append((d, s))
    return sorted(out, key=lambda t: t[0])[:MAX_STATIONS]


def _winter_of(day: str) -> int | None:
    """ "2023-12-05" -> 2024: winters are named by their spring."""
    try:
        y, m = int(day[0:4]), int(day[5:7])
    except ValueError:
        return None
    if m in (11, 12):
        return y + 1
    return y if m in (1, 2, 3, 4) else None


def _winter_days(winter: int) -> int:
    leap = winter % 4 == 0 and (winter % 100 != 0 or winter % 400 == 0)
    return 30 + 31 + 31 + (29 if leap else 28) + 31 + 30


def _fahrenheit(value: float, unit: str) -> float:
    return value * 9 / 5 + 32 if unit == "degC" else value


def winters(elements: list[dict]) -> tuple[list[int], list[SoilFrostWinter]]:
    """AWDB's daily STO elements for one station -> its depths (in) and each complete winter's
    bracket, oldest first."""
    lows: dict[int, dict[int, list[float]]] = defaultdict(lambda: defaultdict(list))
    depths = set()
    for e in elements:
        se = e.get("stationElement") or {}
        if se.get("elementCode") != "STO" or se.get("heightDepth") is None:
            continue
        depth = -int(se["heightDepth"])
        if depth <= 0:
            continue
        depths.add(depth)
        unit = se.get("storedUnitCode") or "degF"
        for v in e.get("values") or []:
            w = _winter_of(str(v.get("date", "")))
            val = v.get("value")
            if w is None or not isinstance(val, (int, float)):
                continue
            f = _fahrenheit(float(val), unit)
            if -40 <= f <= 120:  # outside: a broken sensor
                lows[w][depth].append(f)
    out = []
    for w in sorted(lows):
        need = MIN_SHARE * _winter_days(w)
        full = {d: min(vs) for d, vs in lows[w].items() if len(vs) >= need}
        if not full:
            continue
        frozen_to = not_to = None
        for d in sorted(full):
            if full[d] < FREEZING_F:
                frozen_to = d
            else:
                not_to = d
                break
        if frozen_to is None and not_to is None:
            continue
        out.append(SoilFrostWinter(winter=w, frozen_to_in=frozen_to, not_to_in=not_to))
    return sorted(depths), out


async def _stations_near(
    client: httpx.AsyncClient, lat: float, lon: float, settings: Settings
) -> tuple[list[SoilFrostStation], str | None]:
    """The NRCS stations with soil-temperature winters, and why there are none if so."""
    candidates = []
    for net in NETWORKS:
        candidates += await _stations(client, settings, net)
    near = nearby(candidates, lat, lon)
    if not near:
        return [], f"No NRCS soil-temperature station within {MAX_KM:.0f} km."
    today = datetime.now(UTC).date().isoformat()
    res = check(
        await client.get(
            f"{BASE}/data",
            params={
                "stationTriplets": ",".join(s["stationTriplet"] for _, s in near),
                "elements": "STO:*",
                "duration": "DAILY",
                "beginDate": FIRST_DAY,
                "endDate": today,
            },
            headers={"User-Agent": USER_AGENT},
            timeout=TIMEOUT_S,
        ),
        "NRCS AWDB",
    )
    rows = json_of(res, "NRCS AWDB")
    by_triplet = {r.get("stationTriplet"): r.get("data") or [] for r in rows or []}
    stations = []
    for dist, s in near:
        depths, ws = winters(by_triplet.get(s["stationTriplet"], []))
        if len(ws) < MIN_WINTERS:
            continue
        elev_ft = s.get("elevation")
        stations.append(
            SoilFrostStation(
                triplet=s["stationTriplet"],
                name=str(s.get("name") or s["stationTriplet"]),
                network=NETWORKS.get(s.get("networkCode", ""), s.get("networkCode", "")),
                distance_km=round(dist, 1),
                elevation_m=round(float(elev_ft) * 0.3048) if elev_ft is not None else None,
                depths_in=depths,
                winters=ws,
            )
        )
    if not stations:
        names = ", ".join(f"{s.get('name')} ({d:.0f} km)" for d, s in near)
        return [], f"No winters of soil temperature at the nearest stations: {names}."
    return stations, None


async def fetch(
    client: httpx.AsyncClient, lat: float, lon: float, settings: Settings
) -> Sourced | Uncacheable:
    """Both sources; one failing leaves the other shown, and the answer isn't kept."""
    notes, failed = [], False
    try:
        stations, why = await _stations_near(client, lat, lon, settings)
    except AdapterError as err:
        if not frost_reports.in_area(lat, lon):
            raise
        stations, why, failed = [], f"NRCS soil stations unreadable: {err}.", True
    if why:
        notes.append(why)
    reports = None
    if frost_reports.in_area(lat, lon):
        try:
            reports = frost_reports.nearest(
                await frost_reports.summary(client, settings.data_dir), lat, lon
            )
            if reports is None:
                notes.append(f"No NWS frost-depth site within {frost_reports.MAX_KM:.0f} km.")
        except AdapterError as err:
            notes.append(f"NWS frost reports unreadable: {err}.")
            failed = True
    sources = [SOURCE] if stations or not reports else []
    if reports:
        sources.append(frost_reports.SOURCE)
    if stations or reports:
        notes.append(
            "Measured at the station or site, not here: snow, sod, soil and height change it. "
            "Not the code frost line, which the building department sets."
        )
        value = SoilFrost(stations=stations, reports=reports)
    else:
        value = None
    result = sourced(value, " · ".join(sources), note=" ".join(notes))
    return Uncacheable(result) if failed else result
