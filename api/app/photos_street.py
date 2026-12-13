"""Street-level photos round a building, from Mapillary's API v4 (free client token; images CC
BY-SA 4.0, credited to each contributor). For seeing an existing building's walls, windows and
roof from the road before a visit. Without a token, or when Mapillary can't be reached, the
answer is "unknown" with the reason, never "no photos".
"""

import math

import httpx
from pydantic import Field

from app.adapters.base import USER_AGENT, now_iso
from app.cache import ResponseCache, cache_key
from app.config import Settings
from app.models import Model
from app.structures import M_PER_DEG

URL = "https://graph.mapillary.com/images"
SOURCE = "Mapillary (street-level imagery, CC BY-SA 4.0, by its contributors)"
FIELDS = "id,captured_at,compass_angle,computed_geometry,geometry,thumb_1024_url,creator"


class StreetPhoto(Model):
    id: str
    lon: float
    lat: float
    captured_at: str | None = None
    # Which way the camera faced, degrees clockwise from north.
    compass_deg: float | None = None
    # Whether it faced the point it was asked about (within 60°).
    facing: bool = False
    distance_m: float
    thumb_url: str
    page_url: str
    creator: str | None = None


class StreetPhotos(Model):
    status: str  # "ok" or "unknown"
    source: str = SOURCE
    note: str | None = None
    photos: list[StreetPhoto] = Field(default=[])
    retrieved_at: str = Field(default_factory=now_iso)


def _bearing(lat1, lon1, lat2, lon2) -> float:
    kx = M_PER_DEG * math.cos(math.radians(lat1))
    return math.degrees(math.atan2((lon2 - lon1) * kx, (lat2 - lat1) * M_PER_DEG)) % 360


async def photos_near(
    client: httpx.AsyncClient,
    cache: ResponseCache,
    settings: Settings,
    lat: float,
    lon: float,
    radius_m: float = 60,
) -> StreetPhotos:
    if not settings.mapillary_token:
        return StreetPhotos(
            status="unknown",
            note="No Mapillary token: add a free one as MAPILLARY_TOKEN in .env",
        )
    key = cache_key("mapillary", lat, lon, f"v1|{radius_m:g}")
    if hit := cache.get(key):
        return StreetPhotos(**hit)
    dlat = radius_m / M_PER_DEG
    dlon = radius_m / (M_PER_DEG * math.cos(math.radians(lat)))
    params = {
        "access_token": settings.mapillary_token,
        "bbox": f"{lon - dlon:.6f},{lat - dlat:.6f},{lon + dlon:.6f},{lat + dlat:.6f}",
        "fields": FIELDS,
        "limit": "50",
    }
    try:
        res = await client.get(URL, params=params, headers={"User-Agent": USER_AGENT}, timeout=30)
        res.raise_for_status()
        data = res.json()
    except (httpx.HTTPError, ValueError) as err:
        why = str(err) or type(err).__name__
        return StreetPhotos(status="unknown", note=f"Mapillary didn't answer: {why}"[:200])
    kx = M_PER_DEG * math.cos(math.radians(lat))
    out = []
    for im in data.get("data") or []:
        geom = im.get("computed_geometry") or im.get("geometry") or {}
        coords = geom.get("coordinates") or []
        thumb = im.get("thumb_1024_url")
        if len(coords) < 2 or not thumb:
            continue
        plon, plat = float(coords[0]), float(coords[1])
        dist = math.hypot((plon - lon) * kx, (plat - lat) * M_PER_DEG)
        if dist > radius_m:
            continue
        compass = im.get("compass_angle")
        to_site = _bearing(plat, plon, lat, lon)
        facing = (
            isinstance(compass, int | float) and abs((compass - to_site + 540) % 360 - 180) <= 60
        )
        when = im.get("captured_at")
        out.append(
            StreetPhoto(
                id=str(im["id"]),
                lon=plon,
                lat=plat,
                captured_at=None if when is None else now_iso_from_ms(when),
                compass_deg=float(compass) if isinstance(compass, int | float) else None,
                facing=facing,
                distance_m=round(dist, 1),
                thumb_url=thumb,
                page_url=f"https://www.mapillary.com/app/?pKey={im['id']}",
                creator=(im.get("creator") or {}).get("username"),
            )
        )
    # Those facing the building first, nearest first.
    out.sort(key=lambda p: (not p.facing, p.distance_m))
    result = StreetPhotos(
        status="ok",
        photos=out[:12],
        note=None
        if out
        else "No street photos within reach: Mapillary's coverage is thin off main roads",
    )
    cache.set(key, result.model_dump())
    return result


def now_iso_from_ms(ms) -> str | None:
    from datetime import UTC, datetime

    try:
        return datetime.fromtimestamp(float(ms) / 1000, UTC).date().isoformat()
    except (TypeError, ValueError, OverflowError):
        return None
