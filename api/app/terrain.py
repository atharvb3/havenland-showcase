"""Slope over a drawn parcel: how much of it is gentle, moderate, steep or very steep.

The elevation comes from USGS 3DEP (lidar where flown, else the 10 m DEM) for a square just
covering the parcel, at about GRID_M spacing, the same source and classes as the 3D view's slope
map; AWS Terrain Tiles stand in when 3DEP is down. Results are cached per boundary.
"""

import hashlib
import json
import math
from datetime import UTC, datetime
from pathlib import Path

import httpx
import numpy as np
from pydantic import BaseModel

from app.land import CACHE_VERSION, M_PER_DEG, LandError, fetch_3dep, fetch_terrarium

# Upper bounds, degrees (the same classes as web/src/terrain/slope.ts).
CLASSES = [(8, "gentle"), (15, "moderate"), (25, "steep"), (90, "very steep")]
GRID_M = 3.0
MIN_N, MAX_N = 33, 513
SOURCE_3DEP = "USGS 3DEP elevation (lidar where available, else 10 m)"
SOURCE_TILES = "AWS Terrain Tiles (Terrarium; SRTM/3DEP/others)"


class ParcelSlope(BaseModel):
    area_m2: float  # the parcel's area as counted on the grid
    shares: list[float]  # fraction in each of CLASSES, 0-1
    buildable_m2: float  # under 15 degrees: gentle or moderate
    mean_deg: float
    cell_m: float
    source: str
    retrieved_at: str


def slope_degrees(z: np.ndarray, dx: float, dy: float) -> np.ndarray:
    """Slope at every grid point; np.gradient uses central differences, one-sided at edges."""
    gy, gx = np.gradient(z.astype(np.float64), dy, dx)
    return np.degrees(np.arctan(np.hypot(gx, gy)))


def inside(ring: list[tuple[float, float]], xs: np.ndarray, ys: np.ndarray) -> np.ndarray:
    """Even-odd point-in-polygon for arrays of points (vectorised over the points)."""
    hit = np.zeros(xs.shape, dtype=bool)
    for (x1, y1), (x2, y2) in zip(ring, ring[1:] + ring[:1], strict=True):
        if y1 == y2:
            continue
        crosses = (y1 > ys) != (y2 > ys)
        x_at = x1 + (ys - y1) * (x2 - x1) / (y2 - y1)
        hit ^= crosses & (xs < x_at)
    return hit


def breakdown(slope: np.ndarray, mask: np.ndarray, cell_area: float) -> dict:
    s = slope[mask]
    if not s.size:
        raise LandError("The parcel is smaller than one elevation cell")
    counts = [0] * len(CLASSES)
    lower = 0.0
    for i, (upper, _) in enumerate(CLASSES):
        counts[i] = int(np.count_nonzero((s >= lower) & (s < upper)))
        lower = upper
    total = s.size
    return {
        "area_m2": round(total * cell_area, 1),
        "shares": [round(c / total, 4) for c in counts],
        "buildable_m2": round((counts[0] + counts[1]) * cell_area, 1),
        "mean_deg": round(float(s.mean()), 2),
    }


def _key(ring: list[tuple[float, float]]) -> str:
    return hashlib.sha1(json.dumps(ring).encode()).hexdigest()[:16]


async def parcel_slope(
    client: httpx.AsyncClient, data_dir: Path, ring: list[tuple[float, float]]
) -> ParcelSlope:
    path = data_dir / "land" / f"slope_{CACHE_VERSION}_{_key(ring)}.json"
    if path.exists():
        return ParcelSlope.model_validate_json(path.read_text(encoding="utf-8"))

    lons = [p[0] for p in ring]
    lats = [p[1] for p in ring]
    lat0 = (min(lats) + max(lats)) / 2
    lon0 = (min(lons) + max(lons)) / 2
    m_per_lon = M_PER_DEG * math.cos(math.radians(lat0))
    half = max((max(lons) - min(lons)) * m_per_lon, (max(lats) - min(lats)) * M_PER_DEG) / 2
    half += 2 * GRID_M  # a margin, so the parcel's edge cells have neighbours
    n = int(min(MAX_N, max(MIN_N, math.ceil(2 * half / GRID_M) + 1)))
    box = (
        lon0 - half / m_per_lon,
        lat0 - half / M_PER_DEG,
        lon0 + half / m_per_lon,
        lat0 + half / M_PER_DEG,
    )
    try:
        z, source = await fetch_3dep(client, box, n), SOURCE_3DEP
    except (LandError, httpx.HTTPError):
        z, source = await fetch_terrarium(client, box, n), SOURCE_TILES
    if np.isnan(z).any():
        z = np.where(np.isnan(z), np.nanmedian(z), z)

    cell = 2 * half / (n - 1)
    slope = slope_degrees(z, cell, cell)
    # Grid points: row 0 north, column 0 west.
    cols = np.linspace(box[0], box[2], n)
    rows = np.linspace(box[3], box[1], n)
    xs, ys = np.meshgrid(cols, rows)
    result = ParcelSlope(
        **breakdown(slope, inside(ring, xs, ys), cell * cell),
        cell_m=round(cell, 2),
        source=source,
        retrieved_at=datetime.now(UTC).isoformat(timespec="seconds"),
    )
    if source == SOURCE_3DEP:  # a fallback answer is retried next time
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(result.model_dump_json(), encoding="utf-8")
    return result
