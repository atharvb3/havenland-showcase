"""Roads around a site as lines (OpenStreetMap, ODbL): for lot frontage and access when a
parcel is split. From the local Geofabrik index where it's built (pipeline/build_osm_index.py),
otherwise from Overpass. A failure is an error, not "no roads"."""

import math
from contextlib import closing

import httpx
import numpy as np
from pydantic import Field

from app.adapters import osm, osm_local
from app.adapters.base import AdapterError, now_iso
from app.cache import ResponseCache, cache_key
from app.config import Settings
from app.models import Model

M_PER_DEG = 111_320


class Road(Model):
    name: str | None = None
    # [lon, lat] points.
    points: list[tuple[float, float]]


class Roads(Model):
    lat: float
    lon: float
    radius_m: float
    roads: list[Road] = Field(default=[])
    source: str
    retrieved_at: str


def _local(index: osm_local.LocalOSM, lat: float, lon: float, r: float) -> list[Road]:
    kx = M_PER_DEG * math.cos(math.radians(lat))
    dlat, dlon = r / M_PER_DEG, r / kx
    with closing(index._connect()) as db:
        rows = db.execute(
            "SELECT f.name, f.coords FROM features_idx i JOIN features f ON f.id = i.id"
            " WHERE i.maxx >= ? AND i.minx <= ? AND i.maxy >= ? AND i.miny <= ?"
            " AND f.kind = 'road'",
            (lon - dlon, lon + dlon, lat - dlat, lat + dlat),
        ).fetchall()
    out = []
    for name, blob in rows:
        pts = np.frombuffer(blob, dtype=np.float32).astype(np.float64).reshape(-1, 2)
        if len(pts) >= 2:
            out.append(Road(name=name, points=[(round(x, 6), round(y, 6)) for x, y in pts]))
    return out


async def roads_near(
    client: httpx.AsyncClient,
    cache: ResponseCache,
    settings: Settings,
    lat: float,
    lon: float,
    radius_m: float,
) -> Roads:
    key = cache_key("roads", lat, lon, f"v1|{radius_m:g}")
    if hit := cache.get(key):
        return Roads(**hit)
    index = osm_local.get(settings.data_dir)
    if index and index.covers(lat, lon):
        roads, source = _local(index, lat, lon, radius_m), osm.SOURCE_LOCAL.split(" · ")[0]
    else:
        try:
            elements = await osm._overpass(
                client, settings.overpass_url, osm.build_query(lat, lon, radius_m, 0)
            )
        except (httpx.HTTPError, AdapterError) as err:
            why = str(err) or type(err).__name__  # a timeout has no message of its own
            raise AdapterError(f"OpenStreetMap roads unavailable: {why}") from err
        roads = []
        for el in elements:
            tags = el.get("tags") or {}
            if el.get("type") != "way" or "highway" not in tags:
                continue
            pts = [(round(p["lon"], 6), round(p["lat"], 6)) for p in el.get("geometry") or []]
            if len(pts) >= 2:
                roads.append(Road(name=tags.get("name") or tags.get("ref"), points=pts))
        source = osm.SOURCE.split(" · ")[0]
    result = Roads(
        lat=lat, lon=lon, radius_m=radius_m, roads=roads, source=source, retrieved_at=now_iso()
    )
    cache.set(key, result.model_dump())
    return result
