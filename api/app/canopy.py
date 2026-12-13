"""Trees for the 3D land view (Phase 6): where each tree stands, how tall it is, and how wide
its crown is, from Meta & WRI's High Resolution Canopy Height Maps (global, ~1 m, CC BY 4.0;
AWS Open Data). Heights come from satellite imagery calibrated against aircraft lidar; the
published mean error is a few metres, so the view labels them as estimates.

The map is split into zoom-9 web-mercator tiles named by quadkey, each a cloud-optimised GeoTIFF
of heights in whole metres. Only the window around the site is read (HTTP range requests through
GDAL), so a parcel costs a few MB, not the whole tile. Results are cached next to the land.
"""

import asyncio
import json
import math
from datetime import UTC, datetime
from pathlib import Path

import numpy as np
from pydantic import BaseModel

CHM_URL = (
    "https://dataforgood-fb-data.s3.amazonaws.com/forests/v1/alsgedi_global_v6_float/chm/{qk}.tif"
)
SOURCE = "Meta & WRI High Resolution Canopy Height Maps (~1 m; CC BY 4.0)"
TILE_ZOOM = 9
M_PER_DEG = 111_320
MIN_HEIGHT_M = 1.5  # lower than this is grass and low brush, not a tree
MAX_TREES = 30_000
MERC_R = 6_378_137.0


class Trees(BaseModel):
    lat: float
    lon: float
    radius_m: float
    retrieved_at: str
    source: str
    # One [east m, south m, height m, crown radius m] per tree, in the land view's frame.
    trees: list[list[float]]
    note: str | None = None


def quadkey(lat: float, lon: float, z: int = TILE_ZOOM) -> str:
    n = 2**z
    x = int((lon + 180) / 360 * n)
    y = int((1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2 * n)
    digits = []
    for i in range(z, 0, -1):
        mask = 1 << (i - 1)
        digits.append(str((1 if x & mask else 0) + (2 if y & mask else 0)))
    return "".join(digits)


def _merc(lat: float, lon: float) -> tuple[float, float]:
    return (
        MERC_R * math.radians(lon),
        MERC_R * math.asinh(math.tan(math.radians(lat))),
    )


def _merc_bounds(lat: float, lon: float, radius_m: float):
    dlat = radius_m / M_PER_DEG
    dlon = radius_m / (M_PER_DEG * math.cos(math.radians(lat)))
    x0, y0 = _merc(lat - dlat, lon - dlon)
    x1, y1 = _merc(lat + dlat, lon + dlon)
    return x0, y0, x1, y1


def read_chm(lat: float, lon: float, radius_m: float) -> tuple[np.ndarray, tuple] | None:
    """Canopy heights (m, row 0 north) over the square around the point, and its mercator
    bounds; None where the map has no tile (open ocean). Blocking: run it in a thread."""
    import rasterio  # imported here: GDAL takes a moment to load and only this needs it
    from rasterio.windows import from_bounds

    bounds = _merc_bounds(lat, lon, radius_m)
    corners = {
        quadkey(la, lo, TILE_ZOOM)
        for la in (lat - radius_m / M_PER_DEG, lat + radius_m / M_PER_DEG)
        for lo in (
            lon - radius_m / (M_PER_DEG * math.cos(math.radians(lat))),
            lon + radius_m / (M_PER_DEG * math.cos(math.radians(lat))),
        )
    }
    out = None
    env = {"GDAL_DISABLE_READDIR_ON_OPEN": "EMPTY_DIR", "CPL_VSIL_CURL_ALLOWED_EXTENSIONS": ".tif"}
    with rasterio.Env(**env):
        for qk in sorted(corners):
            try:
                src = rasterio.open("/vsicurl/" + CHM_URL.format(qk=qk))
            except rasterio.errors.RasterioIOError:
                continue  # no tile here
            with src:
                res = src.res[0]
                shape = (
                    max(1, round((bounds[3] - bounds[1]) / res)),
                    max(1, round((bounds[2] - bounds[0]) / res)),
                )
                window = from_bounds(*bounds, src.transform)
                part = src.read(1, window=window, boundless=True, fill_value=0, out_shape=shape)
                out = part if out is None else np.maximum(out, part)
    return None if out is None else (out.astype(np.float32), bounds)


def _neighbourhood_max(a: np.ndarray, k: int) -> np.ndarray:
    pad = k // 2
    padded = np.pad(a, pad, mode="edge")
    windows = np.lib.stride_tricks.sliding_window_view(padded, (k, k))
    return windows.max(axis=(2, 3))


def _smooth3(a: np.ndarray) -> np.ndarray:
    p = np.pad(a, 1, mode="edge")
    return sum(p[i : i + a.shape[0], j : j + a.shape[1]] for i in range(3) for j in range(3)) / 9


def find_trees(chm: np.ndarray, m_per_px: float) -> list[tuple[int, int, float, float]]:
    """Individual crowns as (row, col, height m, crown radius m): local height peaks at least
    MIN_HEIGHT_M tall and ~3 m apart. Each crown's radius is measured where the canopy drops
    below 60% of the tree's height (in 8 directions, averaged), and capped at 0.45 x height + 0.5 m:
    in dense brush the canopy never drops that far, and the measurement would run on into the
    neighbours."""
    smooth = _smooth3(chm)
    k = max(3, int(round(3 / m_per_px)) | 1)  # ~3 m window, odd
    peaks = (smooth >= _neighbourhood_max(smooth, k)) & (chm >= MIN_HEIGHT_M)
    rows, cols = np.nonzero(peaks)
    order = np.argsort(-chm[rows, cols])
    taken = np.zeros_like(peaks)
    sep = max(1, int(round(2.0 / m_per_px)))
    max_steps = int(8 / m_per_px)
    dirs = [(-1, 0), (1, 0), (0, -1), (0, 1), (-1, -1), (-1, 1), (1, -1), (1, 1)]
    trees = []
    for i in order[: MAX_TREES * 2]:
        r, c = int(rows[i]), int(cols[i])
        if taken[max(0, r - sep) : r + sep + 1, max(0, c - sep) : c + sep + 1].any():
            continue  # a plateau or a second peak in the same crown
        taken[r, c] = True
        h = float(chm[r, c])
        reach = []
        for dr, dc in dirs:
            step = 1
            while step <= max_steps:
                rr, cc = r + dr * step, c + dc * step
                if not (0 <= rr < chm.shape[0] and 0 <= cc < chm.shape[1]) or chm[rr, cc] < h * 0.6:
                    break
                step += 1
            reach.append(step * math.hypot(dr, dc) * m_per_px)
        crown = min(float(np.mean(reach)) - m_per_px / 2, 0.45 * h + 0.5)
        trees.append((r, c, h, max(0.6, crown)))
        if len(trees) >= MAX_TREES:
            break
    return trees


def to_local(r: int, c: int, shape, bounds, lat: float, lon: float) -> tuple[float, float]:
    """Pixel centre → (east m, south m) from the site point."""
    x0, y0, x1, y1 = bounds
    mx = x0 + (c + 0.5) / shape[1] * (x1 - x0)
    my = y1 - (r + 0.5) / shape[0] * (y1 - y0)
    plon = math.degrees(mx / MERC_R)
    plat = math.degrees(math.atan(math.sinh(my / MERC_R)))
    east = (plon - lon) * M_PER_DEG * math.cos(math.radians(lat))
    south = -(plat - lat) * M_PER_DEG
    return east, south


async def get_trees(data_dir: Path, lat: float, lon: float, radius_m: float) -> Trees:
    key = f"{lat:.5f}_{lon:.5f}_{radius_m:g}".replace("-", "m")
    path = data_dir / "land" / f"trees_{key}.json"
    if path.exists():
        return Trees.model_validate_json(path.read_text(encoding="utf-8"))
    note = None
    trees: list[list[float]] = []
    try:
        found = await asyncio.to_thread(read_chm, lat, lon, radius_m)
    except Exception as err:  # GDAL network errors come in many types
        return Trees(
            lat=lat,
            lon=lon,
            radius_m=radius_m,
            retrieved_at=datetime.now(UTC).isoformat(timespec="seconds"),
            source=SOURCE,
            trees=[],
            note=f"Canopy height map unavailable ({err}); no trees drawn",
        )
    if found is None:
        note = "The canopy height map has no tile here"
    else:
        chm, bounds = found
        ground_px = (2 * radius_m) / chm.shape[0]
        for r, c, h, crown in await asyncio.to_thread(find_trees, chm, ground_px):
            east, south = to_local(r, c, chm.shape, bounds, lat, lon)
            if abs(east) <= radius_m and abs(south) <= radius_m:
                trees.append([round(east, 1), round(south, 1), round(h, 1), round(crown, 1)])
    result = Trees(
        lat=lat,
        lon=lon,
        radius_m=radius_m,
        retrieved_at=datetime.now(UTC).isoformat(timespec="seconds"),
        source=SOURCE,
        trees=trees,
        note=note,
    )
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(result.model_dump()), encoding="utf-8")
    return result
