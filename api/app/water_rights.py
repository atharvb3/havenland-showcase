"""Water rights at and around a point, from the state water agency's own records.

In the prior-appropriation West, water belongs to whoever holds a right, not to whoever owns the
land beside it: a buyer asks whether the land comes with a right (irrigation, stock, domestic),
how old it is (its priority date decides who is cut off first in a dry year), and who diverts
nearby. Two answers, kept apart:

- here: places of use recorded over the point, i.e. rights the record says are used on this
  land. Whether a right passes with a sale is in the deed and the state's transfer rules.
- nearby: points of diversion within a mile (wells, ditches, pumps), nearest first.

Connected: Montana (DNRC Water Rights Query System), Idaho (IDWR), Utah (Division of Water
Rights; irrigation places of use only), Colorado (DWR net amounts, by structure; Colorado keeps
no place-of-use map, and ditch rights belong to ditch companies' shareholders). Each service is
asked for a fixed field list without owners, so owner names never reach Havenland. Withdrawn,
lapsed, terminated and similar dead records are left out. Missing values are unknown, never 0.
"""

import json
import math
import time
from collections.abc import Callable
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from pathlib import Path

import httpx

from app.adapters.base import USER_AGENT, AdapterError, check, json_of
from app.models import Model
from app.zoning import county_at

MILE_M = 1609.344
EPOCH = datetime(1970, 1, 1, tzinfo=UTC)
RADIUS_MI = 1.0
NEAREST = 12
CACHE_S = 7 * 86400
TIMEOUT_S = 25.0
DEAD = (
    "withdrawn", "lapsed", "terminated", "rejected", "forfeit", "cancel", "expired", "revoked",
    "denied", "abandon", "dismiss", "void", "superseded",
)  # fmt: skip


class WaterRight(Model):
    number: str | None
    name: str | None = None  # a ditch's or well's name, where the record gives one (Colorado)
    status: str | None = None
    kind: str | None = None  # the type or basis of the right: claim, license, decree, permit
    priority: str | None = None  # YYYY-MM-DD
    uses: str | None = None
    source: str | None = None
    flow_cfs: float | None = None
    volume_af: float | None = None
    acres: float | None = None
    link: str | None = None
    miles: float | None = None


class WaterRights(Model):
    status: str  # ok, none, unknown
    state: str | None = None
    source: str | None = None
    places_of_use: bool = False  # the state publishes places of use (so "here" means something)
    here: list[WaterRight] = []
    nearby: list[WaterRight] = []
    radius_miles: float = RADIUS_MI
    large_here: int = 0  # big service areas (a city's, an irrigation district's) over the point
    notes: list[str] = []
    retrieved_at: str


def _num(v) -> float | None:
    try:
        x = float(v)
    except (TypeError, ValueError):
        return None
    return x if x > 0 and x != -9999 else None


def _text(v) -> str | None:
    s = str(v).strip() if v is not None else ""
    return s or None


def _ms_date(v) -> str | None:
    if v is None:
        return None
    try:
        # Not fromtimestamp: it can't take dates before 1970 on Windows, and most rights are.
        return (EPOCH + timedelta(milliseconds=float(v))).date().isoformat()
    except (TypeError, ValueError, OverflowError):
        return None


def _slash_date(v) -> str | None:
    """'1866/06/01' or '20071115' → '1866-06-01'."""
    s = (_text(v) or "").replace("/", "").replace("-", "")
    return f"{s[:4]}-{s[4:6]}-{s[6:8]}" if len(s) == 8 and s.isdigit() else None


def _title(v) -> str | None:
    s = _text(v)
    return s.title() if s and s.isupper() else s


def dead(r: WaterRight) -> bool:
    return any(w in (r.status or "").lower() for w in DEAD)


def _mt_pod(a: dict) -> WaterRight:
    return WaterRight(
        number=_text(a.get("WR_NUMBER")),
        status=_title(a.get("WR_STATUS")),
        kind=_title(a.get("WR_TYPE")),
        priority=_slash_date(a.get("ENF_PRTY_DT_CHAR")) or _ms_date(a.get("ENF_PRTY_DT_DATE")),
        uses=_title(a.get("PURPOSES")),
        source=" · ".join(
            x for x in (_title(a.get("SOURCE_NAME")), _title(a.get("MEANS_OF_DIV"))) if x
        )
        or None,
        flow_cfs=_num(a.get("MAX_FLOW_CFS")),
        volume_af=_num(a.get("MAX_VOL")),
        acres=_num(a.get("MAX_ACRES")),
        link=_text(a.get("URL_ABSTRACT")),
    )


def _mt_pou(a: dict) -> WaterRight:
    r = _mt_pod(a)
    r.uses = " · ".join(x for x in (_title(a.get("PURPOSE")), _title(a.get("IRR_TYPE"))) if x)
    r.uses = r.uses or None
    r.source = None
    r.acres = _num(a.get("ACREAGE")) or _num(a.get("MAX_ACRES"))
    return r


def _id_pod(a: dict) -> WaterRight:
    return WaterRight(
        number=" ".join((_text(a.get("WaterRightNumber")) or "").split()) or None,
        status=_title(a.get("Status")),
        kind=_title(a.get("Basis")),
        priority=_ms_date(a.get("PriorityDate")),
        uses=_title((a.get("Uses") or "").replace(",", ", ")),
        source=" · ".join(x for x in (_title(a.get("Source")), _title(a.get("TributaryOf"))) if x)
        or None,
        flow_cfs=_num(a.get("OverallMaxDiversionRate")),
        volume_af=_num(a.get("OverallMaxDiversionVolume")),
        link=_text(a.get("WRReport")),
    )


def _id_pou(a: dict) -> WaterRight:
    return WaterRight(
        number=" ".join((_text(a.get("WaterRightNumber")) or "").split()) or None,
        status=_title(a.get("Status")),
        priority=_ms_date(a.get("PriorityDate")),
        uses=_title(a.get("WaterUse")),
        source=_title(a.get("Source")),
        acres=_num(a.get("TotalAcres")),
        link=_text(a.get("WRReport")),
    )


def _ut_pod(a: dict) -> WaterRight:
    return WaterRight(
        number=_text(a.get("WRNUM")),
        status=_text(a.get("STATUS")),
        kind=_text(a.get("TYPE_OF_RIGHT")),
        priority=_slash_date(a.get("PRIORITY")),
        # Utah's own letter codes (its search pages give their meanings).
        uses=f"Utah use codes {a['USES']}" if _text(a.get("USES")) else None,
        source=_text(a.get("SOURCE")),
        flow_cfs=_num(a.get("CFS")),
        volume_af=_num(a.get("ACFT")),
        link=_text(a.get("WebLink")),
    )


def _ut_pou(a: dict) -> WaterRight:
    return WaterRight(
        number=_text(a.get("WRNUMS")),
        uses="Irrigation",
        source=_text(a.get("SOURCE")),
        acres=_num(a.get("ACRES")) or _num(a.get("DOCUMENT_ACRES")),
        link=_text(a.get("URL")),
    )


@dataclass(frozen=True)
class Layer:
    url: str
    fields: str
    read: Callable[[dict], WaterRight]
    large: Callable[[dict], bool] | None = None  # a service area, not a parcel's own right


@dataclass(frozen=True)
class Registry:
    state: str
    name: str
    pod: Layer | None
    pou: Layer | None
    note: str | None = None


MT = "https://gis.dnrc.mt.gov/arcgis/rest/services/WRD/WRQS/FeatureServer"
IDWR = "https://gis.idwr.idaho.gov/hosting/rest/services/Allocation"
UT = "https://services.arcgis.com/ZzrwjTRez6FJiOq4/arcgis/rest/services"
CO_URL = "https://dwr.state.co.us/Rest/GET/api/v2/waterrights/netamount/"

REGISTRIES = {
    "30": Registry(
        "MT",
        "Montana DNRC, Water Rights Query System",
        Layer(f"{MT}/1/query", "WR_NUMBER,WR_TYPE,WR_STATUS,ENF_PRTY_DT_DATE,ENF_PRTY_DT_CHAR,"
              "PURPOSES,SOURCE_NAME,MEANS_OF_DIV,MAX_FLOW_CFS,MAX_VOL,MAX_ACRES,URL_ABSTRACT",
              _mt_pod),
        Layer(f"{MT}/2/query", "WR_NUMBER,WR_TYPE,WR_STATUS,ENF_PRTY_DT_DATE,ENF_PRTY_DT_CHAR,"
              "PURPOSE,IRR_TYPE,ACREAGE,MAX_FLOW_CFS,MAX_VOL,MAX_ACRES,URL_ABSTRACT", _mt_pou,
              # A water reservation (instream flow for a basin) isn't any parcel's own right.
              large=lambda a: "RESERVATION" in str(a.get("WR_TYPE") or "").upper()),
        note="Montana's places of use are mapped to the quarter-quarter section or so, not the "
        "parcel line: a right shown here may be used on the neighbour's part of it.",
    ),
    "16": Registry(
        "ID",
        "Idaho Department of Water Resources, water rights",
        Layer(f"{IDWR}/WaterRightPods/FeatureServer/0/query",
              "WaterRightNumber,Status,Basis,PriorityDate,OverallMaxDiversionRate,"
              "OverallMaxDiversionVolume,Source,TributaryOf,Uses,WRReport", _id_pod),
        Layer(f"{IDWR}/WaterRightPous/FeatureServer/0/query",
              "WaterRightNumber,Status,PriorityDate,WaterUse,TotalAcres,Source,WRReport,LargePOU",
              _id_pou,
              large=lambda a: str(a.get("LargePOU") or "").strip().lower() in ("y", "yes", "1",
                                                                               "true")),
    ),
    "49": Registry(
        "UT",
        "Utah Division of Water Rights",
        Layer(f"{UT}/Utah_Points_of_Diversion/FeatureServer/0/query",
              "WRNUM,STATUS,TYPE_OF_RIGHT,PRIORITY,USES,CFS,ACFT,SOURCE,WebLink", _ut_pod),
        Layer(f"{UT}/Utah_Place_of_Use_Irrigation/FeatureServer/0/query",
              "WRNUMS,ACRES,DOCUMENT_ACRES,SOURCE,URL", _ut_pou),
        note="Utah's place-of-use map covers irrigation only.",
    ),
    "08": Registry(
        "CO",
        "Colorado Division of Water Resources, water rights net amounts",
        None,
        None,
        note="Colorado keeps no place-of-use map: whether a right serves this land is in the "
        "deed, the decree, or a ditch company's share records. Ditch rights are held through "
        "shares in the ditch company.",
    ),
}  # fmt: skip


def _miles(lat: float, lon: float, glat: float, glon: float) -> float:
    p1, p2 = math.radians(lat), math.radians(glat)
    a = (
        math.sin((p2 - p1) / 2) ** 2
        + math.cos(p1) * math.cos(p2) * math.sin(math.radians(glon - lon) / 2) ** 2
    )
    return 2 * 6371.0088 * math.asin(math.sqrt(a)) / 1.609344


async def _arcgis(
    client: httpx.AsyncClient, layer: Layer, name: str, lat: float, lon: float, miles: float | None
) -> list[tuple[dict, dict]]:
    params = {
        "geometry": f"{lon:.6f},{lat:.6f}",
        "geometryType": "esriGeometryPoint",
        "inSR": 4326,
        "spatialRel": "esriSpatialRelIntersects",
        "where": "1=1",
        "outFields": layer.fields,
        "returnGeometry": "true" if miles else "false",
        "outSR": 4326,
        "f": "json",
    }
    if miles:
        params.update(distance=miles * MILE_M, units="esriSRUnit_Meter")
    res = check(
        await client.get(
            layer.url, params=params, headers={"User-Agent": USER_AGENT}, timeout=TIMEOUT_S
        ),
        name,
    )
    data = json_of(res, name)
    if not isinstance(data, dict) or "error" in data:
        raise AdapterError(f"{name}: {str((data or {}).get('error', data))[:160]}")
    return [(f.get("attributes") or {}, f.get("geometry") or {}) for f in data.get("features", [])]


def colorado(rows: list[dict], lat: float, lon: float) -> list[WaterRight]:
    """Colorado's net amounts, one per structure (a ditch, well or reservoir): its senior
    priority, the sum of its absolute rights in cfs, the uses as DWR codes."""
    by: dict[str, list[dict]] = {}
    for r in rows:
        by.setdefault(str(r.get("wdid") or r.get("structureName")), []).append(r)
    out = []
    for wdid, rs in by.items():
        first = rs[0]
        dates = sorted(d[:10] for r in rs if (d := _text(r.get("appropriationDate"))))
        cfs = sum(_num(r.get("netAbsolute")) or 0 for r in rs if r.get("decreedUnits") == "C")
        af = sum(_num(r.get("netAbsolute")) or 0 for r in rs if r.get("decreedUnits") == "A")
        uses = sorted({u for r in rs for u in str(r.get("decreedUses") or "")})
        miles = None
        if first.get("latitude") and first.get("longitude"):
            miles = round(_miles(lat, lon, first["latitude"], first["longitude"]), 2)
        out.append(
            WaterRight(
                number=f"WDID {wdid}",
                name=_title(first.get("structureName")),
                kind=_title(first.get("structureType")),
                priority=dates[0] if dates else None,
                uses=f"DWR use codes {''.join(uses)}" if uses else None,
                source=_title(first.get("waterSource")),
                flow_cfs=round(cfs, 4) or None,
                volume_af=round(af, 2) or None,
                link=_text(first.get("moreInformation")),
                miles=miles,
            )
        )
    return out


async def water_rights_at(
    client: httpx.AsyncClient, data_dir: Path, lat: float, lon: float
) -> WaterRights:
    now = datetime.now(UTC).isoformat(timespec="seconds")
    path = data_dir / "water_rights" / f"v2_{lat:.4f}_{lon:.4f}.json".replace("-", "m")
    if path.exists() and time.time() - path.stat().st_mtime < CACHE_S:
        return WaterRights.model_validate_json(path.read_text(encoding="utf-8"))
    try:
        county = await county_at(client, lat, lon)
    except (httpx.HTTPError, AdapterError, ValueError) as err:
        return WaterRights(status="unknown", notes=[f"Couldn't tell the state ({err})"],
                           retrieved_at=now)  # fmt: skip
    reg = REGISTRIES.get(county[0][:2]) if county else None
    if reg is None:
        return WaterRights(
            status="unknown",
            notes=["Havenland doesn't read this state's water-right records yet. The state "
                   "water agency (or, in riparian states, no permit system at all) decides "
                   "who may use water here: ask it what rights serve the parcel."],
            retrieved_at=now,
        )  # fmt: skip
    here: list[WaterRight] = []
    nearby: list[WaterRight] = []
    large = 0
    try:
        if reg.state == "CO":
            res = check(
                await client.get(
                    CO_URL,
                    params={"format": "json", "latitude": f"{lat:.6f}", "longitude": f"{lon:.6f}",
                            "radius": RADIUS_MI, "units": "miles", "pageSize": 500},
                    headers={"User-Agent": USER_AGENT},
                    timeout=TIMEOUT_S,
                ),
                reg.name,
            )  # fmt: skip
            data = json_of(res, reg.name)
            nearby = colorado((data or {}).get("ResultList") or [], lat, lon)
        else:
            if reg.pod:
                for a, g in await _arcgis(client, reg.pod, reg.name, lat, lon, RADIUS_MI):
                    r = reg.pod.read(a)
                    if "x" in g and "y" in g:
                        r.miles = round(_miles(lat, lon, g["y"], g["x"]), 2)
                    nearby.append(r)
            if reg.pou:
                for a, _ in await _arcgis(client, reg.pou, reg.name, lat, lon, None):
                    if reg.pou.large and reg.pou.large(a):
                        large += 1
                        continue
                    here.append(reg.pou.read(a))
    except (httpx.HTTPError, AdapterError, ValueError) as err:
        return WaterRights(
            status="unknown",
            state=reg.state,
            source=reg.name,
            notes=[f"The state's water-right service didn't answer ({err}); try again."],
            retrieved_at=now,
        )
    here = _unique([r for r in here if not dead(r)])
    nearby = [r for r in nearby if not dead(r)]
    nearby.sort(key=lambda r: (r.miles if r.miles is not None else 99, r.priority or "9999"))
    nearby = _unique(nearby)[:NEAREST]
    here.sort(key=lambda r: r.priority or "9999")
    notes = [reg.note] if reg.note else []
    if large:
        notes.append(
            f"The point is also inside the large places of use of {large} right"
            f"{'s' if large > 1 else ''} (a city's or an irrigation district's service area, or a "
            "state water reservation for a whole basin): those aren't this parcel's own rights; "
            "ask any district whether the parcel is assessed for water."
        )
    notes.append(
        "A recorded right isn't proof it passes with the land: the deed, the state's transfer "
        "filing and any ditch-company shares decide. The priority date sets who is cut off "
        "first in a short year (older is safer)."
    )
    out = WaterRights(
        status="ok" if here or nearby else "none",
        state=reg.state,
        source=reg.name,
        places_of_use=reg.pou is not None,
        here=here,
        nearby=nearby,
        large_here=large,
        notes=notes,
        retrieved_at=now,
    )
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(out.model_dump()), encoding="utf-8")
    return out


def _unique(rs: list[WaterRight]) -> list[WaterRight]:
    """One entry per right number (a right with several wells or places is listed once)."""
    seen: set[str] = set()
    out = []
    for r in rs:
        key = r.number or f"{r.name}|{r.priority}"
        if key in seen:
            continue
        seen.add(key)
        out.append(r)
    return out
