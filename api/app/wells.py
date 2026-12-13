"""Wells nearby: what drillers reported for the water wells around a point, from the state's own
well-log registry: how deep they were drilled, where the water stood when they were finished,
what they yielded on the driller's test, when, and for what use.

Connected: Arizona (ADWR Wells55), Oregon (OWRD well reports), Montana (MBMG GWIC), Missouri
(DNR water well certification records), Idaho (IDWR). Each is asked for a fixed list of fields,
never all of them, so owner names and addresses never reach Havenland. Only water wells are kept
(no monitoring, geotechnical or cancelled ones); a depth, level or yield of 0, a null or -9999
is missing, not a measurement.

The search starts a mile out and widens to 3, then 5 miles until five wells turn up, and says
how far it looked. Medians are given with the middle half of the values; with fewer than three
values the values are listed instead. Nothing here predicts the buyer's own well: depth and yield
change a lot within a few hundred feet in fractured rock and karst, a level from drilling day
isn't today's, and a driller's test isn't what a well sustains. Water rights are a separate
question (Arizona's Active Management Areas, for one).
"""

import json
import math
import statistics
import time
from collections.abc import Callable
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from pathlib import Path

import httpx

from app.adapters.base import AdapterError
from app.models import Model
from app.zoning import county_at

MILE_M = 1609.344
RADII_MI = (1, 3, 5)
ENOUGH = 5
NEAREST = 8
CACHE_S = 7 * 86400
TIMEOUT_S = 20.0


class Well(Model):
    id: str | None
    year: int | None
    depth_ft: float | None
    water_ft: float | None  # static water level below ground when drilled
    yield_gpm: float | None
    use: str | None
    log_url: str | None
    miles: float | None = None
    located: str | None = None  # how the point was placed, where the registry says


class Stat(Model):
    n: int  # how many wells gave a value
    median: float | None
    low: float | None  # the middle half: 25th and 75th percentiles
    high: float | None
    min: float | None
    max: float | None
    values: list[float] | None = None  # when there are too few for a median


class WellsNearby(Model):
    status: str  # ok | none | unknown
    state: str | None = None
    source: str | None = None
    radius_miles: float | None = None
    count: int = 0
    depth_ft: Stat | None = None
    water_ft: Stat | None = None
    yield_gpm: Stat | None = None
    years: tuple[int, int, int] | None = None  # oldest, median, newest
    uses: dict[str, int] = {}
    nearest: list[Well] = []
    notes: list[str] = []
    retrieved_at: str


def _num(v) -> float | None:
    try:
        f = float(v)
    except (TypeError, ValueError):
        return None
    return f if f > 0 and f != 9999 else None


def _year(ms) -> int | None:
    try:
        # Not fromtimestamp: on Windows it can't take dates before 1970 (most old wells).
        return (datetime(1970, 1, 1, tzinfo=UTC) + timedelta(milliseconds=float(ms))).year
    except (TypeError, ValueError, OSError, OverflowError):
        return None


@dataclass(frozen=True)
class Registry:
    state: str
    name: str
    url: str
    fields: str
    read: Callable[[dict], Well | None]
    where: str = "1=1"
    note: str | None = None


def _az(a: dict) -> Well | None:
    if a.get("WELL_CANCELLED"):
        return None
    rid = a.get("REGISTRY_ID")
    return Well(
        id=f"55-{rid}" if rid else None,
        year=_year(a.get("INSTALLED")),
        depth_ft=_num(a.get("WELL_DEPTH")),
        water_ft=_num(a.get("WATER_LEVEL")),
        yield_gpm=_num(a.get("PUMPRATE")) or _num(a.get("TESTEDRATE")),
        use=(a.get("WATER_USE") or "").title() or None,
        log_url=None,
        located="center of a parcel of up to 10 acres",
    )


def _or(a: dict) -> Well | None:
    county, nbr = a.get("wl_county_code"), a.get("wl_nbr")
    return Well(
        id=f"{county} {nbr}" if county and nbr else None,
        year=_year(a.get("complete_date")),
        depth_ft=_num(a.get("completed_depth")),
        water_ft=_num(a.get("post_static_water_level")),
        yield_gpm=_num(a.get("yield_gpm")),
        use=a.get("primary_use"),
        log_url=a.get("well_log_url"),
        located=a.get("coordinate_source"),
    )


def _mt(a: dict) -> Well | None:
    gid = a.get("gwicid")
    return Well(
        id=f"GWIC {gid}" if gid else None,
        year=_year(a.get("date_completed")),
        depth_ft=_num(a.get("total_depth_ft_bgs")),
        water_ft=_num(a.get("static_water_level_ft_bgs")),
        yield_gpm=None,
        use=None,
        log_url=f"https://mbmggwic.mtech.edu/sqlserver/v11/reports/SiteSummary.asp?gwicid={gid}"
        if gid
        else None,
        located={"TRS-SEC": "a section's centre (up to about half a mile off)"}.get(
            a.get("geomethod") or "", a.get("geomethod")
        ),
    )


def _mo(a: dict) -> Well | None:
    return Well(
        id=a.get("REF_NUM"),
        year=_year(a.get("DATE_COMPL")),
        depth_ft=_num(a.get("TOTAL_DPTH")),
        water_ft=_num(a.get("SWL")),
        yield_gpm=_num(a.get("WELL_YIELD")),
        use=a.get("WELL_TYPE"),
        log_url=None,
    )


def _id(a: dict) -> Well | None:
    return Well(
        id=str(a.get("WellID")) if a.get("WellID") else None,
        year=_year(a.get("ConstructionDate")),
        depth_ft=_num(a.get("TotalDepth")),
        water_ft=_num(a.get("StaticWaterLevel")),
        yield_gpm=_num(a.get("ProductionRate")),
        use=a.get("WellUse"),
        log_url=a.get("WellDocs"),
    )


REGISTRIES = {
    "04": Registry(
        "AZ",
        "Arizona Department of Water Resources, Wells55 registry",
        "https://services.arcgis.com/C34zQ7veRS0V1t04/arcgis/rest/services/Well_Registry_2024/FeatureServer/0/query",
        "WELL_DEPTH,WATER_LEVEL,PUMPRATE,TESTEDRATE,INSTALLED,WATER_USE,WELL_CANCELLED,REGISTRY_ID",
        _az,
    ),
    "41": Registry(
        "OR",
        "Oregon Water Resources Department, well reports",
        "https://gis.wrd.state.or.us/server/rest/services/dynamic/Well_Reports_Query_WGS84/FeatureServer/0/query",
        "completed_depth,post_static_water_level,yield_gpm,complete_date,primary_use,type_of_log,"
        "wl_county_code,wl_nbr,well_log_url,coordinate_source",
        _or,
        where="type_of_log='Water Well'",
    ),
    "30": Registry(
        "MT",
        "Montana Bureau of Mines and Geology, Ground Water Information Center",
        "https://mbmgmap.mtech.edu/server/rest/services/Water_Resources/GWIC_Database/FeatureServer/4/query",
        "gwicid,total_depth_ft_bgs,static_water_level_ft_bgs,date_completed,geomethod",
        _mt,
        note="Montana's yields are in a separate table not read here: yield unknown.",
    ),
    "29": Registry(
        "MO",
        "Missouri DNR, water well certification records (1986 on)",
        "https://gis.dnr.mo.gov/host/rest/services/geology/water_wells/MapServer/1/query",
        "TOTAL_DPTH,SWL,WELL_YIELD,DATE_COMPL,WELL_TYPE,REF_NUM",
        _mo,
    ),
    "16": Registry(
        "ID",
        "Idaho Department of Water Resources, wells",
        "https://gis.idwr.idaho.gov/hosting/rest/services/Groundwater/Wells/FeatureServer/0/query",
        "TotalDepth,StaticWaterLevel,ProductionRate,ConstructionDate,WellUse,WellDocs,WellID",
        _id,
    ),
}


def _miles(lat: float, lon: float, glat: float, glon: float) -> float:
    p1, p2 = math.radians(lat), math.radians(glat)
    a = (
        math.sin((p2 - p1) / 2) ** 2
        + math.cos(p1) * math.cos(p2) * math.sin(math.radians(glon - lon) / 2) ** 2
    )
    return 2 * 6371.0088 * math.asin(math.sqrt(a)) / 1.609344


def stat(values: list[float]) -> Stat:
    v = sorted(values)
    if not v:
        return Stat(n=0, median=None, low=None, high=None, min=None, max=None)
    if len(v) < 3:
        return Stat(n=len(v), median=None, low=None, high=None, min=v[0], max=v[-1], values=v)
    q = statistics.quantiles(v, n=4, method="inclusive")
    return Stat(n=len(v), median=statistics.median(v), low=q[0], high=q[2], min=v[0], max=v[-1])


async def _ask(client: httpx.AsyncClient, reg: Registry, lat: float, lon: float, miles: float):
    params = {
        "geometry": f"{lon:.6f},{lat:.6f}",
        "geometryType": "esriGeometryPoint",
        "inSR": 4326,
        "spatialRel": "esriSpatialRelIntersects",
        "distance": miles * MILE_M,
        "units": "esriSRUnit_Meter",
        "where": reg.where,
        "outFields": reg.fields,
        "returnGeometry": "true",
        "outSR": 4326,
        "f": "json",
    }
    res = await client.get(reg.url, params=params, timeout=TIMEOUT_S)
    if res.status_code != 200:
        raise AdapterError(f"{reg.name} answered {res.status_code}")
    data = res.json()
    if "error" in data:
        raise AdapterError(f"{reg.name}: {data['error'].get('message', data['error'])}")
    wells = []
    for f in data.get("features", []):
        w = reg.read(f.get("attributes") or {})
        if w is None:
            continue
        g = f.get("geometry") or {}
        if "x" in g and "y" in g:
            w.miles = round(_miles(lat, lon, g["y"], g["x"]), 2)
        wells.append(w)
    return wells


async def wells_nearby(
    client: httpx.AsyncClient, data_dir: Path, lat: float, lon: float
) -> WellsNearby:
    now = datetime.now(UTC).isoformat(timespec="seconds")
    path = data_dir / "wells" / f"{lat:.4f}_{lon:.4f}.json".replace("-", "m")
    if path.exists() and time.time() - path.stat().st_mtime < CACHE_S:
        return WellsNearby.model_validate_json(path.read_text(encoding="utf-8"))
    try:
        county = await county_at(client, lat, lon)
    except (httpx.HTTPError, AdapterError, ValueError) as err:
        return WellsNearby(
            status="unknown", notes=[f"Couldn't tell the state ({err})"], retrieved_at=now
        )
    reg = REGISTRIES.get(county[0][:2]) if county else None
    if reg is None:
        return WellsNearby(
            status="unknown",
            notes=["Havenland doesn't read this state's well logs yet. The state's water agency "
                   "keeps drillers' reports; ask for wells near the parcel."],
            retrieved_at=now,
        )  # fmt: skip
    wells: list[Well] = []
    radius = RADII_MI[0]
    try:
        for radius in RADII_MI:
            wells = await _ask(client, reg, lat, lon, radius)
            if len(wells) >= ENOUGH:
                break
    except (httpx.HTTPError, AdapterError, ValueError) as err:
        return WellsNearby(
            status="unknown",
            state=reg.state,
            source=reg.name,
            notes=[f"The registry didn't answer ({err}); try again."],
            retrieved_at=now,
        )
    notes = [reg.note] if reg.note else []
    if radius > RADII_MI[0]:
        notes.append(f"Fewer than {ENOUGH} wells within a mile: looked out to {radius} miles.")
    years = sorted(w.year for w in wells if w.year)
    uses: dict[str, int] = {}
    for w in wells:
        if w.use:
            uses[w.use] = uses.get(w.use, 0) + 1
    located = {w.located for w in wells if w.located}
    if located:
        notes.append("Locations: " + "; ".join(sorted(located)[:3]) + ".")
    out = WellsNearby(
        status="ok" if wells else "none",
        state=reg.state,
        source=reg.name,
        radius_miles=radius,
        count=len(wells),
        depth_ft=stat([w.depth_ft for w in wells if w.depth_ft]),
        water_ft=stat([w.water_ft for w in wells if w.water_ft]),
        yield_gpm=stat([w.yield_gpm for w in wells if w.yield_gpm]),
        years=(years[0], years[len(years) // 2], years[-1]) if years else None,
        uses=dict(sorted(uses.items(), key=lambda kv: -kv[1])[:6]),
        nearest=sorted((w for w in wells if w.miles is not None), key=lambda w: w.miles)[:NEAREST],
        notes=notes,
        retrieved_at=now,
    )
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(out.model_dump_json(), encoding="utf-8")
    return out


__all__ = ["REGISTRIES", "WellsNearby", "json", "wells_nearby"]
