"""Existing buildings around a site: FEMA's USA Structures (footprints by ORNL, CC BY 4.0).

Each structure is its footprint outline from aerial imagery, with the occupancy FEMA assigned
(residential, commercial...), its area, whether it's an outbuilding, and a height in metres
where one was measured (often blank in rural areas: then "unknown", never estimated here).
Property addresses in the layer aren't read. US and territories only.
"""

import math
from datetime import UTC, datetime, timedelta

import httpx
from pydantic import Field

from app.adapters.base import USER_AGENT, AdapterError, check, json_of, now_iso
from app.cache import ResponseCache, cache_key
from app.models import Model

SOURCE = "FEMA USA Structures (building footprints by ORNL), CC BY 4.0"
URL = (
    "https://services2.arcgis.com/FiaPA4ga0iQKduv3/arcgis/rest/services/"
    "USA_Structures_View/FeatureServer/0/query"
)
FIELDS = "BUILD_ID,OCC_CLS,PRIM_OCC,OUTBLDG,HEIGHT,SQMETERS,IMAGE_DATE,SOURCE"
PAGE = 2000  # the layer's maxRecordCount
MAX_PAGES = 3
M_PER_DEG = 111_320
# The US, Alaska, Hawaii, Puerto Rico and the Pacific territories, roughly.
US_BOXES = [
    (-125.0, 24.0, -66.0, 49.5),
    (-180.0, 51.0, -129.0, 71.5),
    (-161.0, 18.5, -154.5, 22.5),
    (-68.0, 17.5, -64.5, 18.6),
    (144.5, 13.0, 146.2, 20.6),
    (-171.0, -14.6, -168.0, -14.0),
]


class Structure(Model):
    id: str
    occupancy: str | None = None
    use: str | None = None
    outbuilding: bool | None = None
    height_m: float | None = None
    area_m2: float | None = None
    # The outer ring, [lon, lat] points.
    footprint: list[tuple[float, float]]
    imagery_date: str | None = None
    made_by: str | None = None


class Structures(Model):
    lat: float
    lon: float
    radius_m: float
    structures: list[Structure] = Field(default=[])
    source: str = SOURCE
    retrieved_at: str
    note: str | None = None


def in_us(lat: float, lon: float) -> bool:
    return any(w <= lon <= e and s <= lat <= n for w, s, e, n in US_BOXES)


def _text(v) -> str | None:
    v = " ".join(str(v or "").split())
    return v or None


def _date(ms) -> str | None:
    if not isinstance(ms, int | float):
        return None
    # Not fromtimestamp: on Windows it can't take dates before 1970.
    return (datetime(1970, 1, 1, tzinfo=UTC) + timedelta(milliseconds=ms)).date().isoformat()


def _number(v) -> float | None:
    return round(float(v), 2) if isinstance(v, int | float) and v > 0 else None


def parse(features: list[dict]) -> list[Structure]:
    out = []
    for f in features:
        g = f.get("geometry") or {}
        coords = g.get("coordinates") or []
        if g.get("type") == "MultiPolygon":
            coords = max(coords, key=lambda p: len(p[0]) if p else 0, default=[])
        if not coords or not coords[0]:
            continue
        p = f.get("properties") or {}
        out.append(
            Structure(
                id=str(p.get("BUILD_ID") or f.get("id")),
                occupancy=_text(p.get("OCC_CLS")),
                use=_text(p.get("PRIM_OCC")),
                outbuilding={"Y": True, "N": False}.get(str(p.get("OUTBLDG") or "").upper()),
                height_m=_number(p.get("HEIGHT")),
                area_m2=_number(p.get("SQMETERS")),
                footprint=[(round(x, 7), round(y, 7)) for x, y, *_ in coords[0]],
                imagery_date=_date(p.get("IMAGE_DATE")),
                made_by=_text(p.get("SOURCE")),
            )
        )
    return out


async def structures_at(
    client: httpx.AsyncClient, cache: ResponseCache, lat: float, lon: float, radius_m: float
) -> Structures:
    if not in_us(lat, lon):
        return Structures(
            lat=lat,
            lon=lon,
            radius_m=radius_m,
            retrieved_at=now_iso(),
            note="USA Structures covers the US and its territories only",
        )
    key = cache_key("usa_structures", lat, lon, f"v1|{radius_m:g}")
    if hit := cache.get(key):
        return Structures(**hit)
    dlat = radius_m / M_PER_DEG
    dlon = radius_m / (M_PER_DEG * math.cos(math.radians(lat)))
    params = {
        "geometry": f"{lon - dlon},{lat - dlat},{lon + dlon},{lat + dlat}",
        "geometryType": "esriGeometryEnvelope",
        "inSR": "4326",
        "spatialRel": "esriSpatialRelIntersects",
        "outFields": FIELDS,
        "outSR": "4326",
        "orderByFields": "OBJECTID",
        "resultRecordCount": str(PAGE),
        "f": "geojson",
    }
    features: list[dict] = []
    note = None
    for page in range(MAX_PAGES):
        try:
            res = await client.get(
                URL,
                params={**params, "resultOffset": str(page * PAGE)},
                headers={"User-Agent": USER_AGENT},
                timeout=30,
            )
        except httpx.HTTPError as err:
            raise AdapterError(f"USA Structures unreachable: {err}") from err
        data = json_of(check(res, "USA Structures"), "USA Structures")
        if "error" in data:
            raise AdapterError(f"USA Structures answered: {str(data['error'])[:200]}")
        batch = data.get("features") or []
        features += batch
        more = (data.get("properties") or {}).get("exceededTransferLimit") or data.get(
            "exceededTransferLimit"
        )
        if len(batch) < PAGE and not more:
            break
    else:
        note = f"More than {PAGE * MAX_PAGES} structures nearby: only the first are shown"
    result = Structures(
        lat=lat,
        lon=lon,
        radius_m=radius_m,
        structures=parse(features),
        retrieved_at=now_iso(),
        note=note if note else (None if features else "No mapped structures here"),
    )
    cache.set(key, result.model_dump())
    return result
