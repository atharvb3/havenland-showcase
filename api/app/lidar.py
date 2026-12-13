"""A building's roof measured from USGS 3DEP lidar: its height over the ground, eave and ridge,
pitch and shape, from the point cloud over its footprint.

USGS publishes every 3DEP lidar project as Entwine Point Tiles (EPT) on AWS Open Data
(s3://usgs-lidar-public, public domain): an octree of LAZ files in Web Mercator (EPSG:3857) with
heights in metres. pipeline/build_lidar_index.py lists the projects with their bounds in
data/lidar_projects.json. For a footprint we try the projects whose bounds hold it, newest
first, walk the octree to the tiles that touch the footprint, read them (laspy with the lazrs
decoder) and measure:

- ground: the ground-classified points round the footprint (class 2), median;
- roof: the building-classified points inside it (class 6), else everything 2 m over the ground
  that isn't noise;
- eave and ridge: the roof points' 5th and 98th height percentiles over the ground;
- shape: a plane fit (flat under 4°, else a shed) against a hip (rising at one slope from every
  edge) and a gable (falling away from a ridge along either axis); the best fit names it and
  its slope is the pitch. L-shapes, dormers and the like come out "complex" when none fits.
"""

import asyncio
import io
import json
import math
import re
from pathlib import Path

import httpx
import numpy as np
from pydantic import Field

from app.adapters.base import now_iso
from app.cache import ResponseCache, cache_key
from app.config import Settings
from app.models import Model

SOURCE = "USGS 3DEP lidar point cloud (Entwine Point Tiles on AWS Open Data)"
PAD_M = 4.0
MAX_NODES = 120
R_EARTH = 6378137.0
GROUND, BUILDING, NOISE = 2, 6, {7, 18}


class RoofMeasure(Model):
    status: str  # "ok" or "unknown"
    source: str = SOURCE
    note: str | None = None
    dataset: str | None = None
    year: int | None = None
    points: int = 0
    # Roof points per m² of footprint.
    density_m2: float | None = None
    ground_m: float | None = None  # ground elevation, m
    eave_height_m: float | None = None  # over the ground
    ridge_height_m: float | None = None
    kind: str | None = None  # "flat", "shed", "gable", "hip", "complex"
    pitch_deg: float | None = None
    # A gable's ridge line, degrees clockwise from north (0-180).
    ridge_bearing_deg: float | None = None
    # Fit residual, m (RMS of roof points about the fitted shape).
    fit_rms_m: float | None = None
    classified: bool = False
    retrieved_at: str = Field(default_factory=now_iso)


class RoofQuery(Model):
    # The building's outline, [lon, lat] points.
    footprint: list[tuple[float, float]] = Field(min_length=3, max_length=200)


def merc(lon: float, lat: float) -> tuple[float, float]:
    x = math.radians(lon) * R_EARTH
    y = math.log(math.tan(math.pi / 4 + math.radians(lat) / 2)) * R_EARTH
    return x, y


def inside(ring: np.ndarray, x: np.ndarray, y: np.ndarray) -> np.ndarray:
    """Points inside a polygon ring (even-odd rule)."""
    c = np.zeros(len(x), dtype=bool)
    n = len(ring)
    for i in range(n):
        x1, y1 = ring[i]
        x2, y2 = ring[(i + 1) % n]
        if y1 == y2:
            continue
        cross = (y1 > y) != (y2 > y)
        xi = (x2 - x1) * (y - y1) / (y2 - y1) + x1
        c ^= cross & (x < xi)
    return c


def _year(name: str) -> int | None:
    years = [int(y) for y in re.findall(r"(?<!\d)(?:19|20)\d\d(?!\d)", name)]
    return max(years) if years else None


def projects(data_dir: Path) -> list[dict] | None:
    path = data_dir / "lidar_projects.json"
    if not path.exists():
        return None
    return json.loads(path.read_text(encoding="utf-8"))["projects"]


def covering(rows: list[dict], x: float, y: float) -> list[dict]:
    """Projects whose bounds (Web Mercator) hold the point, newest first."""
    hits = [
        p
        for p in rows
        if p["bounds"][0] <= x <= p["bounds"][3] and p["bounds"][1] <= y <= p["bounds"][4]
    ]
    return sorted(hits, key=lambda p: _year(p["name"]) or 0, reverse=True)


async def _nodes(client: httpx.AsyncClient, base: str, ept: dict, box) -> list[str]:
    """Octree nodes ("D-X-Y-Z") with points whose cube meets the box (x0, y0, x1, y1)."""
    bx0, by0, _, bx1, by1, _ = ept["bounds"]
    x0, y0, x1, y1 = box
    hier: dict[str, int] = {}

    async def load(key: str) -> None:
        res = await client.get(f"{base}/ept-hierarchy/{key}.json", timeout=60)
        res.raise_for_status()
        hier.update(res.json())

    await load("0-0-0-0")
    found: list[str] = []
    stack = ["0-0-0-0"]
    while stack and len(found) < MAX_NODES:
        key = stack.pop()
        if hier.get(key) == -1:
            await load(key)
        count = hier.get(key, 0)
        if not count:
            continue
        d, x, y, z = (int(v) for v in key.split("-"))
        size = (bx1 - bx0) / 2**d
        nx0, ny0 = bx0 + x * size, by0 + y * size
        if nx0 > x1 or nx0 + size < x0 or ny0 > y1 or ny0 + size < y0:
            continue
        found.append(key)
        for dx in (0, 1):
            for dy in (0, 1):
                for dz in (0, 1):
                    child = f"{d + 1}-{2 * x + dx}-{2 * y + dy}-{2 * z + dz}"
                    if child in hier:
                        stack.append(child)
    return found


def _read(blob: bytes) -> np.ndarray:
    import laspy  # BSD-2; LAZ through lazrs (MIT)

    las = laspy.read(io.BytesIO(blob))
    return np.column_stack(
        (np.asarray(las.x), np.asarray(las.y), np.asarray(las.z), np.asarray(las.classification))
    )


async def _points(client: httpx.AsyncClient, base: str, nodes: list[str]) -> np.ndarray:
    sem = asyncio.Semaphore(8)

    async def one(key: str) -> np.ndarray:
        async with sem:
            res = await client.get(f"{base}/ept-data/{key}.laz", timeout=120)
            res.raise_for_status()
            return await asyncio.to_thread(_read, res.content)

    parts = await asyncio.gather(*(one(k) for k in nodes))
    return np.vstack(parts) if parts else np.zeros((0, 4))


FIT_OK_M = 0.45


def _fit(A: np.ndarray, z: np.ndarray) -> tuple[np.ndarray, float]:
    """Least squares, then again without the worst tenth of the points; the coefficients and
    the RMS of the kept points."""
    coef, *_ = np.linalg.lstsq(A, z, rcond=None)
    r = np.abs(A @ coef - z)
    keep = r <= np.percentile(r, 90)
    if keep.sum() >= A.shape[1] + 3:
        coef, *_ = np.linalg.lstsq(A[keep], z[keep], rcond=None)
        r = np.abs(A[keep] @ coef - z[keep])
    return coef, float(np.sqrt(np.mean(r**2)))


def _edge_distance(ring: np.ndarray, x: np.ndarray, y: np.ndarray) -> np.ndarray:
    """Each point's distance to the nearest edge of the ring."""
    best = np.full(len(x), np.inf)
    for i in range(len(ring)):
        a, b = ring[i], ring[(i + 1) % len(ring)]
        v = b - a
        L2 = float(v @ v) or 1.0
        t = np.clip(((x - a[0]) * v[0] + (y - a[1]) * v[1]) / L2, 0, 1)
        best = np.minimum(best, np.hypot(x - (a[0] + t * v[0]), y - (a[1] + t * v[1])))
    return best


def measure(ring_m: np.ndarray, pts: np.ndarray, classified: bool) -> dict:
    """Roof figures from points in local metres (x east, y north, z elevation, class)."""
    x, y, z, cls = pts[:, 0], pts[:, 1], pts[:, 2], pts[:, 3].astype(int)
    inn = inside(ring_m, x, y)
    ground_pts = z[(cls == GROUND) & ~inn]
    if len(ground_pts) < 10:
        ground_pts = z[cls == GROUND]
    if len(ground_pts) < 10:
        return {"note": "Too few ground points round the footprint to measure from"}
    ground = float(np.median(ground_pts))
    roof = (
        inn & (cls == BUILDING) if classified else inn & (z > ground + 2) & ~np.isin(cls, [*NOISE])
    )
    if roof.sum() < 30:
        roof = inn & (z > ground + 2) & ~np.isin(cls, [*NOISE])
    if roof.sum() < 30:
        return {
            "note": "Too few points on the roof (is the building newer than the survey?)",
            "ground_m": ground,
        }
    rx, ry, rz = x[roof], y[roof], z[roof] - ground
    cx, cy = rx.mean(), ry.mean()
    # The footprint's axes (from its outline, evenly sampled), for a ridge along either.
    edge = np.vstack(
        [np.linspace(ring_m[i], ring_m[(i + 1) % len(ring_m)], 20) for i in range(len(ring_m))]
    )
    _, _, vt = np.linalg.svd(edge - edge.mean(axis=0), full_matrices=False)
    # Shapes, each a linear fit (trimmed of the worst tenth, chimneys and branches, and refit):
    # a plane; a hip (rising at one slope from every edge of the footprint); a gable (falling
    # away from a ridge along either axis).
    plane, plane_rms = _fit(np.column_stack((rx - cx, ry - cy, np.ones_like(rx))), rz)
    plane_slope = math.degrees(math.atan(math.hypot(plane[0], plane[1])))
    hip, hip_rms = _fit(np.column_stack((_edge_distance(ring_m, rx, ry), np.ones_like(rx))), rz)
    best_g = (math.inf, 0.0, vt[0])
    for ridge, across in ((vt[0], vt[1]), (vt[1], vt[0])):
        v = (rx - cx) * across[0] + (ry - cy) * across[1]
        for v0 in np.linspace(np.percentile(v, 25), np.percentile(v, 75), 21):
            g, rms = _fit(np.column_stack((np.abs(v - v0), np.ones_like(v))), rz)
            if g[0] < 0 and rms < best_g[0]:
                best_g = (rms, float(-g[0]), ridge)
    gable_rms, gable_k, along = best_g
    hip_rms = hip_rms if hip[0] > 0 else math.inf
    shaped = min(gable_rms, hip_rms)
    if shaped < plane_rms * 0.8 and shaped <= FIT_OK_M:
        if gable_rms <= hip_rms:
            kind, pitch, fit = "gable", math.degrees(math.atan(gable_k)), gable_rms
        else:
            kind, pitch, fit = "hip", math.degrees(math.atan(hip[0])), hip_rms
    elif plane_rms <= FIT_OK_M:
        kind, pitch, fit = ("flat" if plane_slope < 4 else "shed"), plane_slope, plane_rms
    else:
        kind, pitch, fit = "complex", None, min(plane_rms, shaped)
    area = (
        abs(
            np.sum(
                ring_m[:, 0] * np.roll(ring_m[:, 1], -1) - np.roll(ring_m[:, 0], -1) * ring_m[:, 1]
            )
        )
        / 2
    )
    bearing = round(math.degrees(math.atan2(along[0], along[1])) % 180, 0)
    return {
        "ground_m": round(ground, 2),
        "points": int(roof.sum()),
        "density_m2": round(float(roof.sum() / area), 1) if area > 0 else None,
        "eave_height_m": round(float(np.percentile(rz, 5)), 2),
        "ridge_height_m": round(float(np.percentile(rz, 98)), 2),
        "kind": kind,
        "pitch_deg": None if pitch is None else round(pitch, 1),
        "ridge_bearing_deg": bearing if kind == "gable" else None,
        "fit_rms_m": round(fit, 2),
    }  # fmt: skip


async def roof_at(
    client: httpx.AsyncClient,
    cache: ResponseCache,
    settings: Settings,
    footprint: list[tuple[float, float]],
) -> RoofMeasure:
    lon = sum(p[0] for p in footprint) / len(footprint)
    lat = sum(p[1] for p in footprint) / len(footprint)
    key = cache_key(
        "lidar_roof", lat, lon, "v4|" + ";".join(f"{a:.6f},{b:.6f}" for a, b in footprint)
    )
    if hit := cache.get(key):
        return RoofMeasure(**hit)
    rows = projects(settings.data_dir)
    if rows is None:
        return RoofMeasure(
            status="unknown",
            note="The lidar project index isn't built here: run pipeline/build_lidar_index.py",
        )
    xy = np.array([merc(a, b) for a, b in footprint])
    cx, cy = xy[:, 0].mean(), xy[:, 1].mean()
    k = 1 / math.cos(math.radians(lat))  # Web Mercator metres per ground metre here
    pad = PAD_M * k
    box = (xy[:, 0].min() - pad, xy[:, 1].min() - pad, xy[:, 0].max() + pad, xy[:, 1].max() + pad)
    candidates = covering(rows, cx, cy)
    if not candidates:
        return RoofMeasure(status="unknown", note="No USGS 3DEP lidar covers this spot yet")
    # Bounds are boxes: the newest project over the point may have no points right here.
    proj, pts = None, np.zeros((0, 4))
    for proj in candidates[:4]:
        base = proj["url"].rsplit("/", 1)[0]
        try:
            res = await client.get(proj["url"], timeout=60)
            res.raise_for_status()
            nodes = await _nodes(client, base, res.json(), box)
            pts = await _points(client, base, nodes)
        except (httpx.HTTPError, ValueError, OSError) as err:
            return RoofMeasure(
                status="unknown",
                dataset=proj["name"],
                note=f"Couldn't read the point cloud: {err}"[:200],
            )
        inbox = (
            (pts[:, 0] >= box[0])
            & (pts[:, 0] <= box[2])
            & (pts[:, 1] >= box[1])
            & (pts[:, 1] <= box[3])
        )
        pts = pts[inbox]
        if len(pts) >= 50:
            break
    if len(pts) < 50:
        return RoofMeasure(
            status="unknown",
            dataset=proj["name"],
            note="The lidar here has no points over this building",
        )
    local = np.column_stack(((pts[:, 0] - cx) / k, (pts[:, 1] - cy) / k, pts[:, 2], pts[:, 3]))
    ring = np.column_stack(((xy[:, 0] - cx) / k, (xy[:, 1] - cy) / k))
    classified = bool(np.any(local[:, 3] == BUILDING))
    m = await asyncio.to_thread(measure, ring, local, classified)
    note = m.pop("note", None)
    result = RoofMeasure(
        status="ok" if "kind" in m else "unknown",
        dataset=proj["name"],
        year=_year(proj["name"]),
        classified=classified,
        note=note,
        **m,
    )
    cache.set(key, result.model_dump())
    return result
