"""Mapped constraints on building around a site: FEMA's 100-year floodplain and the USFWS
National Wetlands Inventory, as outlines (both US public domain).

These feed the buildable-area map. Each source is fetched on its own; one that fails or has no
coverage comes back with a note (shown as "unknown"), never as "no constraint". Outlines are
simplified to about 2 m and clipped to the box around the site. US only.
"""

import math

import httpx
from pydantic import Field

from app.adapters.base import USER_AGENT, check, json_of, now_iso
from app.cache import ResponseCache, cache_key
from app.models import Model
from app.structures import M_PER_DEG, in_us

FLOOD_URL = "https://hazards.fema.gov/arcgis/rest/services/public/NFHL/MapServer/28/query"
FLOOD_SOURCE = "FEMA National Flood Hazard Layer (special flood hazard areas)"
WETLAND_URL = (
    "https://fwspublicservices.wim.usgs.gov/wetlandsmapservice/rest/services/"
    "Wetlands/MapServer/0/query"
)
WETLAND_SOURCE = "USFWS National Wetlands Inventory"
LIMIT = 1000
SIMPLIFY_DEG = 0.00002  # about 2 m


class Area(Model):
    kind: str  # "flood" or "wetland"
    label: str
    # Rings of [lon, lat]: outer rings and holes alike (read them even-odd).
    rings: list[list[tuple[float, float]]]


class Layer(Model):
    status: str  # "ok" or "unknown"
    areas: list[Area] = Field(default=[])
    source: str
    note: str | None = None


class Constraints(Model):
    lat: float
    lon: float
    radius_m: float
    flood: Layer
    wetlands: Layer
    retrieved_at: str


def clip(ring: list[tuple[float, float]], box: tuple[float, float, float, float]):
    """Sutherland-Hodgman against the box (w, s, e, n). Concave rings may keep zero-width
    slivers along the box edge, which an even-odd inside test ignores."""
    w, s, e, n = box
    edges = [
        (lambda p: p[0] >= w, lambda a, b: _cut_x(a, b, w)),
        (lambda p: p[0] <= e, lambda a, b: _cut_x(a, b, e)),
        (lambda p: p[1] >= s, lambda a, b: _cut_y(a, b, s)),
        (lambda p: p[1] <= n, lambda a, b: _cut_y(a, b, n)),
    ]
    pts = list(ring)
    for inside, cut in edges:
        if not pts:
            break
        out = []
        for i, cur in enumerate(pts):
            prev = pts[i - 1]
            if inside(cur):
                if not inside(prev):
                    out.append(cut(prev, cur))
                out.append(cur)
            elif inside(prev):
                out.append(cut(prev, cur))
        pts = out
    return [(round(x, 6), round(y, 6)) for x, y in pts] if len(pts) >= 3 else []


def _cut_x(a, b, x):
    t = (x - a[0]) / (b[0] - a[0])
    return (x, a[1] + (b[1] - a[1]) * t)


def _cut_y(a, b, y):
    t = (y - a[1]) / (b[1] - a[1])
    return (a[0] + (b[0] - a[0]) * t, y)


def parse(features: list[dict], kind: str, box) -> list[Area]:
    out = []
    for f in features:
        a = f.get("attributes") or {}
        rings = [
            clip([(x, y) for x, y, *_ in r], box)
            for r in (f.get("geometry") or {}).get("rings") or []
        ]
        rings = [r for r in rings if r]
        if not rings:
            continue
        if kind == "flood":
            sub = " ".join(str(a.get("ZONE_SUBTY") or "").split())
            label = f"Flood zone {a.get('FLD_ZONE') or '?'}" + (f" ({sub.lower()})" if sub else "")
        else:
            label = f"{a.get('WETLAND_TYPE') or 'Wetland'} ({a.get('ATTRIBUTE') or '?'})"
        out.append(Area(kind=kind, label=label, rings=rings))
    return out


async def _layer(client, url, source, kind, where, fields, box) -> Layer:
    w, s, e, n = box
    params = {
        "where": where,
        "geometry": f"{w},{s},{e},{n}",
        "geometryType": "esriGeometryEnvelope",
        "inSR": "4326",
        "spatialRel": "esriSpatialRelIntersects",
        "outFields": fields,
        "outSR": "4326",
        "returnGeometry": "true",
        "maxAllowableOffset": str(SIMPLIFY_DEG),
        "geometryPrecision": "6",
        "resultRecordCount": str(LIMIT),
        "f": "json",
    }
    name = "FEMA flood map" if kind == "flood" else "the wetlands inventory"
    try:
        res = await client.get(url, params=params, headers={"User-Agent": USER_AGENT}, timeout=40)
        data = json_of(check(res, source), source)
    except Exception as err:  # noqa: BLE001 - any failure is "unknown" for this layer
        return Layer(status="unknown", source=source, note=f"Couldn't reach {name}: {err}"[:200])
    if "error" in data:
        return Layer(
            status="unknown", source=source, note=f"{name} answered: {str(data['error'])[:150]}"
        )
    features = data.get("features") or []
    note = None
    if data.get("exceededTransferLimit"):
        note = f"More than {LIMIT} areas nearby: only the first are shown"
    elif not features:
        note = "None mapped here"
    return Layer(status="ok", areas=parse(features, kind, box), source=source, note=note)


async def constraints_at(
    client: httpx.AsyncClient, cache: ResponseCache, lat: float, lon: float, radius_m: float
) -> Constraints:
    if not in_us(lat, lon):
        note = "Mapped for the US only"
        return Constraints(
            lat=lat,
            lon=lon,
            radius_m=radius_m,
            flood=Layer(status="unknown", source=FLOOD_SOURCE, note=note),
            wetlands=Layer(status="unknown", source=WETLAND_SOURCE, note=note),
            retrieved_at=now_iso(),
        )
    key = cache_key("constraints", lat, lon, f"v1|{radius_m:g}")
    if hit := cache.get(key):
        return Constraints(**hit)
    dlat = radius_m / M_PER_DEG
    dlon = radius_m / (M_PER_DEG * math.cos(math.radians(lat)))
    box = (lon - dlon, lat - dlat, lon + dlon, lat + dlat)
    flood = await _layer(
        client, FLOOD_URL, FLOOD_SOURCE, "flood", "SFHA_TF='T'", "FLD_ZONE,ZONE_SUBTY", box
    )
    wetlands = await _layer(
        client, WETLAND_URL, WETLAND_SOURCE, "wetland", "1=1", "ATTRIBUTE,WETLAND_TYPE", box
    )
    result = Constraints(
        lat=lat, lon=lon, radius_m=radius_m, flood=flood, wetlands=wetlands, retrieved_at=now_iso()
    )
    # Cache only when both answered, so an outage isn't remembered.
    if flood.status == "ok" and wetlands.status == "ok":
        cache.set(key, result.model_dump())
    return result
