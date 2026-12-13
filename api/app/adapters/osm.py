"""Nearest road and water from OpenStreetMap (Overpass API, ODbL); nearest town from GeoNames.

Overpass is the slowest, least predictable source, so it uses small bounding boxes (fast,
spatially indexed) and widens only for what it didn't find. If Overpass is down or busy the
town still shows, as an uncached partial result.
"""

import asyncio
import logging
import math
import time

import httpx

from app.adapters import osm_local, towns
from app.adapters.base import USER_AGENT, AdapterError, Uncacheable, check, json_of, sourced
from app.config import Settings
from app.models import Nearby, Sourced

log = logging.getLogger("havenland.osm")

SOURCE = "OpenStreetMap via Overpass API · GeoNames"
SOURCE_LOCAL = "OpenStreetMap (local Geofabrik extract) · GeoNames"
TIMEOUT_S = 14.0  # outer limit; Overpass itself gets OVERPASS_BUDGET_S
OVERPASS_BUDGET_S = 11.0

ROADS = (
    "^(motorway|trunk|primary|secondary|tertiary|unclassified|residential|service|track"
    "|living_street|road)(_link)?$"
)
WATERWAYS = "^(river|stream|canal)$"

# Half-widths of the search boxes, in metres. Near first; far only for what's missing.
BACKOFF_S = 60  # after Overpass fails, leave it alone this long (respects its rate limits)
_backoff_until = 0.0

NEAR = {"road": 400, "water": 1500}
FAR = {"road": 5000, "water": 10000}
M_PER_DEG = 111_320


def cache_params(_settings: Settings) -> str:
    return "v4"  # v4: a point on a lake reads as on the water


def _bbox(lat: float, lon: float, half_m: float) -> str:
    dlat = half_m / M_PER_DEG
    dlon = half_m / (M_PER_DEG * math.cos(math.radians(lat)))
    return f"{lat - dlat:.6f},{lon - dlon:.6f},{lat + dlat:.6f},{lon + dlon:.6f}"


def build_query(lat: float, lon: float, road_m: float, water_m: float) -> str:
    parts = []
    if road_m:
        parts.append(f'way[highway~"{ROADS}"]({_bbox(lat, lon, road_m)});')
    if water_m:
        box = _bbox(lat, lon, water_m)
        parts += [
            f'way[waterway~"{WATERWAYS}"]({box});',
            f"way[natural=water]({box});",
            f"relation[natural=water]({box});",
            f"node[natural=spring]({box});",
        ]
    return f"[out:json][timeout:10];({''.join(parts)});out geom;"


def _kind(tags: dict) -> str | None:
    if "highway" in tags:
        return "road"
    if "waterway" in tags or tags.get("natural") in ("water", "spring"):
        return "water"
    return None


def _paths(el: dict) -> list[list[tuple[float, float]]]:
    if el["type"] == "node":
        return [[(el["lat"], el["lon"])]]
    if el["type"] == "way":
        return [[(p["lat"], p["lon"]) for p in el.get("geometry") or []]]
    return [
        [(p["lat"], p["lon"]) for p in m.get("geometry") or []]
        for m in el.get("members") or []
        if m.get("geometry")
    ]


def distance_m(lat: float, lon: float, paths: list[list[tuple[float, float]]]) -> float | None:
    """Shortest distance from the point to any node or segment, in a local flat projection."""
    kx = M_PER_DEG * math.cos(math.radians(lat))

    def xy(p: tuple[float, float]) -> tuple[float, float]:
        return (p[1] - lon) * kx, (p[0] - lat) * M_PER_DEG

    best = None
    for path in paths:
        pts = [xy(p) for p in path]
        if len(pts) == 1:
            d = math.hypot(*pts[0])
            best = d if best is None else min(best, d)
        for (ax, ay), (bx, by) in zip(pts, pts[1:], strict=False):
            vx, vy = bx - ax, by - ay
            seg2 = vx * vx + vy * vy
            t = 0.0 if seg2 == 0 else max(0.0, min(1.0, -(ax * vx + ay * vy) / seg2))
            d = math.hypot(ax + t * vx, ay + t * vy)
            best = d if best is None else min(best, d)
    return best


def inside(lat: float, lon: float, rings: list[list[tuple[float, float]]]) -> bool:
    """Even-odd: whether a ray east from the point crosses the rings' edges an odd number of
    times. A multipolygon's member ways together make closed rings, so they can be passed as is."""
    odd = False
    for ring in rings:
        for (y0, x0), (y1, x1) in zip(ring, ring[1:], strict=False):
            if (y0 > lat) != (y1 > lat) and x0 + (lat - y0) * (x1 - x0) / (y1 - y0) > lon:
                odd = not odd
    return odd


def _area(el: dict, tags: dict) -> bool:
    """A water area (a lake, a pond, a reservoir), not a river's line."""
    if tags.get("natural") != "water":
        return False
    if el["type"] == "relation":
        return True
    g = el.get("geometry") or []
    return el["type"] == "way" and len(g) > 3 and g[0] == g[-1]


def nearest(lat: float, lon: float, elements: list[dict]) -> dict[str, tuple[float, str | None]]:
    """For roads and water, (distance in metres, display name) of the closest element. A point
    inside a lake is 0 from water, and "on_water" names the lake."""
    found: dict[str, tuple[float, str | None]] = {}
    for el in elements:
        tags = el.get("tags") or {}
        kind = _kind(tags)
        if not kind:
            continue
        paths = _paths(el)
        if kind == "water" and _area(el, tags) and inside(lat, lon, paths):
            name = tags.get("name") or tags.get("water") or "water"
            found["water"] = found["on_water"] = (0.0, name)
            continue
        d = distance_m(lat, lon, paths)
        if d is None or (kind in found and found[kind][0] <= d):
            continue
        name = tags.get("name") or tags.get("ref")
        if not name and kind == "road":
            name = f"{tags['highway'].replace('_', ' ')} road"
        if not name and kind == "water":
            name = tags.get("waterway") or tags.get("water") or tags.get("natural")
        found[kind] = (d, name)
    return found


async def _overpass(client: httpx.AsyncClient, url: str, query: str) -> list[dict]:
    res = await client.post(
        url, data={"data": query}, headers={"User-Agent": USER_AGENT}, timeout=OVERPASS_BUDGET_S
    )
    return json_of(check(res, "Overpass"), "Overpass").get("elements", [])


async def roads_and_water(
    client: httpx.AsyncClient, lat: float, lon: float, url: str
) -> dict[str, tuple[float, str | None]]:
    found = nearest(lat, lon, await _overpass(client, url, build_query(lat, lon, **_m(NEAR))))
    missing = {k: (FAR[k] if k not in found else 0) for k in ("road", "water")}
    if any(missing.values()):
        far = await _overpass(client, url, build_query(lat, lon, **_m(missing)))
        more = nearest(lat, lon, far)
        if "on_water" in more:
            found["water"] = found["on_water"] = more["on_water"]
        found.update({k: v for k, v in more.items() if k not in found})
    return found


def _m(radii: dict[str, float]) -> dict[str, float]:
    return {"road_m": radii["road"], "water_m": radii["water"]}


async def fetch(
    client: httpx.AsyncClient, lat: float, lon: float, settings: Settings
) -> Sourced | Uncacheable:
    places = await towns.get_places(client, settings.data_dir)
    town = towns.nearest_town(places, lat, lon)

    global _backoff_until
    overpass_error = None
    found: dict[str, tuple[float, str | None]] = {}
    # Inside a built pilot state, answer from the local extract: fast and independent of Overpass.
    local = osm_local.get(settings.data_dir)
    region = local.covers(lat, lon) if local else None
    if local and region:
        found = await asyncio.to_thread(_local_lookup, local, lat, lon)
    elif time.monotonic() < _backoff_until:
        wait = _backoff_until - time.monotonic()
        overpass_error = f"Overpass was busy a moment ago; trying again in {wait:.0f} s"
    else:
        try:
            found = await asyncio.wait_for(
                roads_and_water(client, lat, lon, settings.overpass_url), OVERPASS_BUDGET_S
            )
        except TimeoutError:
            overpass_error = f"Overpass didn't answer within {OVERPASS_BUDGET_S:g} s"
        except (AdapterError, httpx.HTTPError) as err:
            why = (str(err).strip().splitlines() or [""])[0].rstrip(" :.")[:160]
            overpass_error = f"Overpass unavailable ({why or type(err).__name__})"
        if overpass_error:
            _backoff_until = time.monotonic() + BACKOFF_S

    def km(kind: str) -> float | None:
        return round(found[kind][0] / 1000, 2) if kind in found else None

    def name(kind: str) -> str | None:
        return found[kind][1] if kind in found else None

    nearby = Nearby(
        road_km=km("road"),
        road_name=name("road"),
        water_km=km("water"),
        water_name=name("water"),
        town=town[0] if town else None,
        town_km=town[1] if town else None,
        town_population=town[2] if town else None,
        on_water=("on_water" in found) if found else None,
    )
    town_note = "Town: nearest GeoNames place with population ≥ 1,000 (CC BY 4.0)."
    if overpass_error:
        log.warning("nearby %s,%s: %s", lat, lon, overpass_error)
        note = f"Roads and water unknown: {overpass_error}. Reload to retry. {town_note}"
        return Uncacheable(sourced(nearby, SOURCE, unit="km", note=note))
    where = (
        f"a local extract of {region.region.title()}"
        + (f" (OSM data as of {region.osm_timestamp[:10]})" if region.osm_timestamp else "")
        if region
        else "OpenStreetMap"
    )
    lake = (
        f"The point is on open water ({found['on_water'][1]}), not land: move the pin ashore. "
        if "on_water" in found
        else ""
    )
    note = lake + (
        f"Straight-line distances. Roads searched within {FAR['road'] // 1000} km and water "
        f"within {FAR['water'] // 1000} km in {where}; OSM can be incomplete in rural areas "
        f"(© OpenStreetMap contributors, ODbL). {town_note}"
    )
    return sourced(nearby, SOURCE_LOCAL if region else SOURCE, unit="km", note=note)


def _local_lookup(
    local: osm_local.LocalOSM, lat: float, lon: float
) -> dict[str, tuple[float, str | None]]:
    found = {}
    for kind in ("road", "water"):
        hit = local.nearest(lat, lon, kind, [NEAR[kind], FAR[kind] / 2, FAR[kind]])
        if hit:
            found[kind] = hit
    lake = local.water_at(lat, lon)
    if lake:
        found["water"] = found["on_water"] = (0.0, lake)
    return found
