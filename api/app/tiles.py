"""Map overlay tiles that browsers can't fetch from the publisher directly.

The USDA Forest Service's Wildfire Risk to Communities image service doesn't send usable CORS
headers to browsers, so the map's wildfire layer comes through here: one fixed layer (never an
open proxy), standard web-mercator z/x/y tiles rendered by the service's exportImage, cached on
disk for TILE_TTL_DAYS. The legend is passed through as the publisher draws it.
"""

import json
import math
import time
from pathlib import Path

import httpx

from app.adapters.base import USER_AGENT

WRC_BP = (
    "https://imagery.geoplatform.gov/iipp/rest/services/Fire_Aviation/"
    "USFS_EDW_RMRS_WRC_BurnProbability/ImageServer"
)
MAX_ZOOM = 16
TILE_TTL_DAYS = 30
ORIGIN = 20037508.342789244  # web-mercator half-width, metres


class TileError(Exception):
    pass


def tile_bbox(z: int, x: int, y: int) -> tuple[float, float, float, float]:
    """(xmin, ymin, xmax, ymax) of a z/x/y tile in EPSG:3857 metres."""
    size = 2 * ORIGIN / 2**z
    xmin = -ORIGIN + x * size
    ymax = ORIGIN - y * size
    return xmin, ymax - size, xmin + size, ymax


def _fresh(path: Path) -> bool:
    return path.exists() and time.time() - path.stat().st_mtime < TILE_TTL_DAYS * 86400


async def wildfire_tile(client: httpx.AsyncClient, data_dir: Path, z: int, x: int, y: int) -> bytes:
    if not (0 <= z <= MAX_ZOOM and 0 <= x < 2**z and 0 <= y < 2**z):
        raise TileError("No such tile")
    path = data_dir / "tiles" / "wildfire" / str(z) / str(x) / f"{y}.png"
    if _fresh(path):
        return path.read_bytes()
    bbox = ",".join(f"{v:.3f}" for v in tile_bbox(z, x, y))
    params = {
        "bbox": bbox,
        "bboxSR": 3857,
        "imageSR": 3857,
        "size": "256,256",
        "format": "png32",
        "f": "image",
    }
    try:
        res = await client.get(
            f"{WRC_BP}/exportImage", params=params, headers={"User-Agent": USER_AGENT}, timeout=30
        )
    except httpx.HTTPError as err:
        raise TileError(f"Wildfire tiles unavailable ({err})") from err
    if res.status_code != 200 or not res.headers.get("content-type", "").startswith("image/"):
        raise TileError(f"Wildfire tiles answered HTTP {res.status_code}")
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(res.content)
    return res.content


async def wildfire_legend(client: httpx.AsyncClient, data_dir: Path) -> dict:
    path = data_dir / "tiles" / "wildfire" / "legend.json"
    if _fresh(path):
        return json.loads(path.read_text(encoding="utf-8"))
    try:
        res = await client.get(
            f"{WRC_BP}/legend", params={"f": "json"}, headers={"User-Agent": USER_AGENT}, timeout=20
        )
        data = res.json()
    except (httpx.HTTPError, ValueError) as err:
        raise TileError(f"Wildfire legend unavailable ({err})") from err
    if res.status_code != 200 or "layers" not in data:
        raise TileError(f"Wildfire legend answered HTTP {res.status_code}")
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data), encoding="utf-8")
    return data


def lonlat_to_tile(lon: float, lat: float, z: int) -> tuple[int, int]:
    n = 2**z
    x = int((lon + 180) / 360 * n)
    y = int((1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2 * n)
    return x, y
