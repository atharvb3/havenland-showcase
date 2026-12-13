"""Point elevation from the USGS 3DEP Elevation Point Query Service (US only, no key).

EPQS latency swings from 0.5 s to 20 s+. If it hasn't answered within EPQS_BUDGET_S, the
point's elevation comes from the AWS Terrain Tiles (Tilezen's terrarium tiles on AWS Open Data;
in the US they're USGS 3DEP 1/3 arc-second, about 10 m), read between the four nearest pixels;
and failing those, Open-Meteo's 90 m Copernicus DEM. Either is labelled with its source and not
cached, so the next request tries USGS again.
"""

import asyncio
import io
import math

import httpx
from PIL import Image

from app.adapters.base import AdapterError, Uncacheable, check, json_of, sourced
from app.config import Settings
from app.models import Sourced

SOURCE = "USGS 3DEP Elevation Point Query Service"
SOURCE_FALLBACK = "Open-Meteo Elevation API · Copernicus GLO-90 DEM"
URL = "https://epqs.nationalmap.gov/v1/json"
OM_ELEVATION = "https://api.open-meteo.com/v1/elevation"
TILES = "https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png"
SOURCE_TILES = "AWS Terrain Tiles (Tilezen terrarium) · USGS 3DEP 1/3 arc-second in the US"
TILE_ZOOM = 14  # ~9.5 m pixels at the equator, ~7 m at 45°: finer than the 10 m data
TILES_TIMEOUT_S = 6.0
NO_DATA = -1_000_000
EPQS_BUDGET_S = 4.0
TIMEOUT_S = 8.0


def cache_params(_settings: Settings) -> str:
    return ""


async def _epqs(client: httpx.AsyncClient, lat: float, lon: float) -> Sourced:
    params = {"x": lon, "y": lat, "wkid": 4326, "units": "Meters", "includeDate": "false"}
    data = json_of(check(await client.get(URL, params=params), "USGS EPQS"), "USGS EPQS")
    try:
        value = float(data["value"])
    except (KeyError, TypeError, ValueError) as err:
        raise AdapterError(f"USGS EPQS returned no elevation value: {str(data)[:200]}") from err
    if value <= NO_DATA + 1:
        return sourced(None, SOURCE, note="No 3DEP elevation here (the service covers the US only)")
    note = None
    if res := data.get("resolution"):
        # EPQS reports resolution in metres for some rasters and in degrees for others.
        metres = res * 111_320 if res < 0.01 else res
        note = f"3DEP raster at ~{metres:.0f} m resolution"
    return sourced(round(value, 1), SOURCE, unit="m", note=note)


def terrarium(rgb: tuple[int, int, int]) -> float:
    """A terrarium pixel's height, m: (R × 256 + G + B / 256) − 32768."""
    r, g, b = rgb[:3]
    return r * 256 + g + b / 256 - 32768


async def _tiles(client: httpx.AsyncClient, lat: float, lon: float) -> float:
    """The height at the point from its terrarium tile, between the four nearest pixels."""
    n = 2**TILE_ZOOM
    fx = (lon + 180) / 360 * n
    fy = (1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2 * n
    tx, ty = int(fx), int(fy)
    url = TILES.format(z=TILE_ZOOM, x=tx, y=ty)
    res = check(await client.get(url, timeout=TILES_TIMEOUT_S), "AWS Terrain Tiles")
    img = Image.open(io.BytesIO(res.content)).convert("RGB")
    # Pixel centres sit at half-pixels; clamp at the tile's edge.
    px = min(max((fx - tx) * 256 - 0.5, 0), 255)
    py = min(max((fy - ty) * 256 - 0.5, 0), 255)
    x0, y0 = min(int(px), 254), min(int(py), 254)
    dx, dy = px - x0, py - y0
    h = [[terrarium(img.getpixel((x0 + i, y0 + j))) for i in (0, 1)] for j in (0, 1)]
    top = h[0][0] * (1 - dx) + h[0][1] * dx
    bottom = h[1][0] * (1 - dx) + h[1][1] * dx
    return top * (1 - dy) + bottom * dy


async def _fallback(client: httpx.AsyncClient, lat: float, lon: float, why: str) -> Uncacheable:
    try:
        value = await _tiles(client, lat, lon)
    except (AdapterError, httpx.HTTPError, OSError, ValueError):
        value = None
    if value is not None and value > -500:
        note = (
            f"{why}, so this is the same USGS 3DEP data (about 10 m) read from the AWS Terrain "
            "Tiles instead; reload to retry USGS."
        )
        return Uncacheable(sourced(round(value, 1), SOURCE_TILES, unit="m", note=note))
    return await _copernicus(client, lat, lon, why)


async def _copernicus(client: httpx.AsyncClient, lat: float, lon: float, why: str) -> Uncacheable:
    params = {"latitude": f"{lat:.6f}", "longitude": f"{lon:.6f}"}
    data = json_of(check(await client.get(OM_ELEVATION, params=params), "Open-Meteo"), "Open-Meteo")
    values = data.get("elevation") or []
    if not values or values[0] is None:
        raise AdapterError(f"{why}, and Open-Meteo had no elevation either")
    note = f"{why}, so this is the 90 m Copernicus DEM value instead; reload to retry USGS."
    return Uncacheable(sourced(round(float(values[0]), 1), SOURCE_FALLBACK, unit="m", note=note))


async def fetch(
    client: httpx.AsyncClient, lat: float, lon: float, _settings: Settings
) -> Sourced | Uncacheable:
    try:
        return await asyncio.wait_for(_epqs(client, lat, lon), EPQS_BUDGET_S)
    except TimeoutError:
        return await _fallback(client, lat, lon, f"USGS didn't answer within {EPQS_BUDGET_S:g} s")
    except (AdapterError, httpx.HTTPError) as err:
        return await _fallback(client, lat, lon, f"USGS was unavailable ({err})")
