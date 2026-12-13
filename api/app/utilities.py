"""Power lines around a site, for how far a house is from the grid.

- Transmission lines (69 kV and up) from HIFLD's Electric Power Transmission Lines layer (US
  government open data; ArcGIS feature service). These are the big lines, with their voltage.
- Local lines and poles (the distribution a house connects to) from OpenStreetMap (ODbL), where
  volunteers have mapped them (often not in rural areas): from the local Geofabrik index where
  it's built with power (pipeline/build_osm_index.py), else through Overpass.

Each source is read on its own; one that fails is "unknown" with a note, never "no lines".
"""

import asyncio
import math

import httpx
from pydantic import Field

from app.adapters import osm, osm_local
from app.adapters.base import USER_AGENT, AdapterError, check, json_of, now_iso
from app.cache import ResponseCache, cache_key
from app.config import Settings
from app.models import Model
from app.structures import M_PER_DEG, in_us

HIFLD_URL = (
    "https://services1.arcgis.com/Hp6G80Pky0om7QvQ/arcgis/rest/services/"
    "Electric_Power_Transmission_Lines/FeatureServer/0/query"
)
HIFLD_SOURCE = "HIFLD Electric Power Transmission Lines"
OSM_SOURCE = "OpenStreetMap power lines and poles (Overpass)"
OSM_LOCAL_SOURCE = "OpenStreetMap power lines and poles (local Geofabrik extract)"


class PowerLine(Model):
    kind: str  # "transmission", "line", "minor_line"
    voltage_kv: float | None = None
    # [lon, lat] points.
    points: list[tuple[float, float]]


class PowerPoint(Model):
    kind: str  # "pole", "tower", "transformer"
    lon: float
    lat: float


class PowerLayer(Model):
    status: str  # "ok" or "unknown"
    source: str
    note: str | None = None
    lines: list[PowerLine] = Field(default=[])
    points: list[PowerPoint] = Field(default=[])


class Utilities(Model):
    lat: float
    lon: float
    radius_m: float
    transmission: PowerLayer
    local: PowerLayer
    retrieved_at: str


def _box(lat: float, lon: float, r: float) -> tuple[float, float, float, float]:
    dlat = r / M_PER_DEG
    dlon = r / (M_PER_DEG * math.cos(math.radians(lat)))
    return lon - dlon, lat - dlat, lon + dlon, lat + dlat


async def _hifld(client: httpx.AsyncClient, box) -> PowerLayer:
    w, s, e, n = box
    params = {
        "where": "1=1",
        "geometry": f"{w},{s},{e},{n}",
        "geometryType": "esriGeometryEnvelope",
        "inSR": "4326",
        "spatialRel": "esriSpatialRelIntersects",
        "outFields": "VOLTAGE,OWNER,TYPE,VOLT_CLASS",
        "outSR": "4326",
        "returnGeometry": "true",
        "maxAllowableOffset": "0.00002",
        "geometryPrecision": "6",
        "f": "json",
        "resultRecordCount": "200",
    }
    try:
        res = await client.get(
            HIFLD_URL, params=params, headers={"User-Agent": USER_AGENT}, timeout=40
        )
        data = json_of(check(res, HIFLD_SOURCE), HIFLD_SOURCE)
    except Exception as err:  # noqa: BLE001 - any failure is "unknown"
        return PowerLayer(
            status="unknown", source=HIFLD_SOURCE, note=f"Couldn't reach it: {err}"[:200]
        )
    if "error" in data:
        return PowerLayer(status="unknown", source=HIFLD_SOURCE, note=str(data["error"])[:200])
    lines = []
    for f in data.get("features") or []:
        volt = (f.get("attributes") or {}).get("VOLTAGE")
        kv = float(volt) if isinstance(volt, int | float) and volt > 0 else None
        for path in (f.get("geometry") or {}).get("paths") or []:
            if len(path) >= 2:
                lines.append(
                    PowerLine(
                        kind="transmission", voltage_kv=kv, points=[(p[0], p[1]) for p in path]
                    )
                )
    return PowerLayer(
        status="ok", source=HIFLD_SOURCE, lines=lines, note=None if lines else "None mapped here"
    )


def _osm_query(lat: float, lon: float, r: float) -> str:
    around = f"(around:{r:.0f},{lat:.6f},{lon:.6f})"
    return (
        "[out:json][timeout:25];("
        f'way["power"~"^(line|minor_line)$"]{around};'
        f'node["power"~"^(pole|tower|transformer)$"]{around};'
        ");out geom tags;"
    )


async def _osm(client: httpx.AsyncClient, url: str, lat: float, lon: float, r: float) -> PowerLayer:
    try:
        elements = await osm._overpass(client, url, _osm_query(lat, lon, r))
    except (httpx.HTTPError, AdapterError) as err:
        why = str(err) or type(err).__name__  # a timeout has no message of its own
        return PowerLayer(
            status="unknown", source=OSM_SOURCE, note=f"Overpass didn't answer: {why}"[:200]
        )
    lines, points = [], []
    for el in elements:
        tags = el.get("tags") or {}
        power = tags.get("power")
        if el.get("type") == "way" and power in ("line", "minor_line") and el.get("geometry"):
            kv = _kv(tags.get("voltage"))
            pts = [(g["lon"], g["lat"]) for g in el["geometry"]]
            if len(pts) >= 2:
                lines.append(PowerLine(kind=power, voltage_kv=kv, points=pts))
        elif el.get("type") == "node" and power in ("pole", "tower", "transformer"):
            points.append(PowerPoint(kind=power, lon=el["lon"], lat=el["lat"]))
    note = (
        None if lines or points else "None mapped here (rural lines are often not in OpenStreetMap)"
    )
    return PowerLayer(status="ok", source=OSM_SOURCE, lines=lines, points=points, note=note)


def _kv(volts: str | None) -> float | None:
    """OSM's voltage tag is in volts, sometimes several separated by ';': the first, in kV."""
    first = str(volts or "").split(";")[0].strip()
    return float(first) / 1000 if first.isdigit() else None


def _osm_local(index: osm_local.LocalOSM, cov, lat: float, lon: float, r: float) -> PowerLayer:
    kinds = ["power:line", "power:minor_line", "power:pole", "power:tower", "power:transformer"]
    kx = M_PER_DEG * math.cos(math.radians(lat))
    lines, points = [], []
    for kind, name, pts in index.within(lat, lon, r, kinds):
        tag = kind.removeprefix("power:")
        if tag in ("line", "minor_line") and len(pts) >= 2:
            lines.append(
                PowerLine(
                    kind=tag,
                    voltage_kv=_kv(name),
                    points=[(round(x, 6), round(y, 6)) for x, y in pts],
                )
            )
        elif len(pts) == 1:
            x, y = pts[0]
            # The box query is a square; keep the points in the circle Overpass would use.
            if math.hypot((x - lon) * kx, (y - lat) * M_PER_DEG) <= r:
                points.append(PowerPoint(kind=tag, lon=round(x, 6), lat=round(y, 6)))
    note = (
        None if lines or points else "None mapped here (rural lines are often not in OpenStreetMap)"
    )
    stamp = f", OSM data of {cov.osm_timestamp[:10]}" if cov.osm_timestamp else ""
    return PowerLayer(
        status="ok", source=f"{OSM_LOCAL_SOURCE}{stamp}", lines=lines, points=points, note=note
    )


async def utilities_at(
    client: httpx.AsyncClient,
    cache: ResponseCache,
    settings: Settings,
    lat: float,
    lon: float,
    radius_m: float,
) -> Utilities:
    if not in_us(lat, lon):
        hifld = PowerLayer(status="unknown", source=HIFLD_SOURCE, note="Mapped for the US only")
    else:
        hifld = None
    index = osm_local.get(settings.data_dir)
    cov = index.covers(lat, lon) if index and "power" in index.kinds else None
    key = cache_key("utilities", lat, lon, f"v1|{radius_m:g}|{'local' if cov else 'overpass'}")
    if hit := cache.get(key):
        return Utilities(**hit)
    transmission = hifld or await _hifld(client, _box(lat, lon, radius_m))
    if cov:
        local = await asyncio.to_thread(_osm_local, index, cov, lat, lon, radius_m)
    else:
        local = await _osm(client, settings.overpass_url, lat, lon, radius_m)
    result = Utilities(
        lat=lat,
        lon=lon,
        radius_m=radius_m,
        transmission=transmission,
        local=local,
        retrieved_at=now_iso(),
    )
    # Cache only when both answered, so an outage isn't remembered.
    if transmission.status == "ok" and local.status == "ok":
        cache.set(key, result.model_dump())
    return result
