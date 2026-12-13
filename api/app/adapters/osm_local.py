"""Nearest road / water from the local OpenStreetMap index (pipeline/build_osm_index.py).

The index holds Geofabrik extracts for the pilot states in an SQLite R*Tree. Lookups take
milliseconds and don't depend on the public Overpass server. Points outside the built states
return None, and the adapter falls back to Overpass.
"""

import json
import math
import sqlite3
from contextlib import closing
from dataclasses import dataclass
from pathlib import Path

import numpy as np

M_PER_DEG = 111_320
WATER_RAY_M = 150_000  # how far the on-water test looks for a lake's far shores
_cache: dict[Path, tuple[float, "LocalOSM"]] = {}


def _in_ring(x: float, y: float, ring: list) -> bool:
    inside = False
    j = len(ring) - 1
    for i in range(len(ring)):
        xi, yi = ring[i]
        xj, yj = ring[j]
        if (yi > y) != (yj > y) and x < (xj - xi) * (y - yi) / (yj - yi) + xi:
            inside = not inside
        j = i
    return inside


def in_poly(x: float, y: float, poly: dict) -> bool:
    """Inside an outline: in one of its outer rings and none of its holes."""
    return any(_in_ring(x, y, r) for r in poly["outer"]) and not any(
        _in_ring(x, y, r) for r in poly.get("holes", [])
    )


@dataclass
class Coverage:
    region: str
    minx: float
    maxx: float
    miny: float
    maxy: float
    osm_timestamp: str


class LocalOSM:
    def __init__(self, path: Path):
        self.path = path
        with closing(self._connect()) as db:
            self.coverage = [Coverage(*row) for row in db.execute(
                "SELECT region, minx, maxx, miny, maxy, osm_timestamp FROM coverage"
            )]  # fmt: skip
            # Each state's outline, where the build stored one (older builds have only boxes).
            try:
                self.polys = {
                    r: json.loads(rings)
                    for r, rings in db.execute("SELECT region, rings FROM coverage_poly")
                }
            except sqlite3.OperationalError:
                self.polys = {}
            # What the build holds. Indexes built before power lines were added have no meta
            # table: they hold roads and water only.
            try:
                row = db.execute("SELECT value FROM meta WHERE key = 'kinds'").fetchone()
            except sqlite3.OperationalError:
                row = None
            self.kinds = set((row[0] if row else "road,water").split(","))

    def within(
        self, lat: float, lon: float, r: float, kinds: list[str]
    ) -> list[tuple[str, str | None, np.ndarray]]:
        """Every stored piece of these kinds whose box meets the square of half-side r metres:
        (kind, name, [[lon, lat], ...])."""
        kx = M_PER_DEG * math.cos(math.radians(lat))
        dlat, dlon = r / M_PER_DEG, r / kx
        marks = ",".join("?" * len(kinds))
        with closing(self._connect()) as db:
            rows = db.execute(
                "SELECT f.kind, f.name, f.coords FROM features_idx i JOIN features f ON f.id = i.id"
                " WHERE i.maxx >= ? AND i.minx <= ? AND i.maxy >= ? AND i.miny <= ?"
                f" AND f.kind IN ({marks})",
                (lon - dlon, lon + dlon, lat - dlat, lat + dlat, *kinds),
            ).fetchall()
        return [
            (kind, name, np.frombuffer(blob, dtype=np.float32).astype(np.float64).reshape(-1, 2))
            for kind, name, blob in rows
        ]

    def _connect(self) -> sqlite3.Connection:
        # Read-only, one short-lived connection per lookup (lookups run in worker threads), always
        # closed so a rebuild can replace the file on Windows while the API is running.
        return sqlite3.connect(f"file:{self.path.as_posix()}?mode=ro", uri=True)

    def covers(self, lat: float, lon: float) -> Coverage | None:
        """The built state the point is in: inside its outline where one is stored (a state's
        box overlaps its neighbours), else inside its box."""
        for c in self.coverage:
            if not (c.minx <= lon <= c.maxx and c.miny <= lat <= c.maxy):
                continue
            poly = self.polys.get(c.region)
            if poly is None or in_poly(lon, lat, poly):
                return c
        return None

    def nearest(
        self, lat: float, lon: float, kind: str, radii_m: list[float]
    ) -> tuple[float, str | None] | None:
        """Closest feature of `kind` within the largest radius, searching outward."""
        kx = M_PER_DEG * math.cos(math.radians(lat))
        with closing(self._connect()) as db:
            for r in radii_m:
                dlat, dlon = r / M_PER_DEG, r / kx
                rows = db.execute(
                    "SELECT f.name, f.coords FROM features_idx i JOIN features f ON f.id = i.id"
                    " WHERE i.maxx >= ? AND i.minx <= ? AND i.maxy >= ? AND i.miny <= ?"
                    " AND f.kind = ?",
                    (lon - dlon, lon + dlon, lat - dlat, lat + dlat, kind),
                ).fetchall()
                best: tuple[float, str | None] | None = None
                for name, blob in rows:
                    pts = np.frombuffer(blob, dtype=np.float32).astype(np.float64).reshape(-1, 2)
                    d = _distance_m(pts, lat, lon, kx)
                    if best is None or d < best[0]:
                        best = (d, name)
                # Only trust a hit inside this radius; a box corner can hold a farther one.
                if best and best[0] <= r:
                    return best
        return None

    def water_at(self, lat: float, lon: float, reach_m: float = WATER_RAY_M) -> str | None:
        """The name of the stored lake or pond the point is in, else None.

        Shores are stored as lines in pieces, so this counts, for each water name, how often a
        ray from the point crosses that water's pieces going east, west, north and south: out
        of a lake every way crosses its shore an odd number of times. A river's line can be
        crossed an odd number of times one way, never all four."""
        if "water" not in self.kinds:
            return None
        kx = M_PER_DEG * math.cos(math.radians(lat))
        dlat, dlon = reach_m / M_PER_DEG, reach_m / kx
        with closing(self._connect()) as db:

            def line(minx: float, maxx: float, miny: float, maxy: float):
                return db.execute(
                    "SELECT f.name, f.coords FROM features_idx i JOIN features f ON f.id = i.id"
                    " WHERE i.maxx >= ? AND i.minx <= ? AND i.maxy >= ? AND i.miny <= ?"
                    " AND f.kind = 'water'",
                    (minx, maxx, miny, maxy),
                ).fetchall()

            across = line(lon - dlon, lon + dlon, lat, lat)
            along = line(lon, lon, lat - dlat, lat + dlat)
        counts: dict[str | None, list[int]] = {}
        for rows, axis in ((across, 0), (along, 1)):
            # axis 0: the east-west ray (crossings of the point's latitude, left or right of it)
            at, other = (lat, lon) if axis == 0 else (lon, lat)
            for name, blob in rows:
                pts = np.frombuffer(blob, dtype=np.float32).astype(np.float64).reshape(-1, 2)
                if len(pts) < 2:
                    continue
                u = pts[:, 1] if axis == 0 else pts[:, 0]  # the coordinate the ray holds fixed
                v = pts[:, 0] if axis == 0 else pts[:, 1]
                u0, u1, v0, v1 = u[:-1], u[1:], v[:-1], v[1:]
                hit = (u0 > at) != (u1 > at)
                if not hit.any():
                    continue
                cross = v0[hit] + (at - u0[hit]) * (v1[hit] - v0[hit]) / (u1[hit] - u0[hit])
                c = counts.setdefault(name, [0, 0, 0, 0])
                c[axis * 2] += int((cross > other).sum())
                c[axis * 2 + 1] += int((cross < other).sum())
        for name, c in counts.items():
            if all(n % 2 for n in c):
                return name or "water"
        return None


def _distance_m(pts: np.ndarray, lat: float, lon: float, kx: float) -> float:
    """Shortest distance from the point to a polyline (or single node), in a local projection."""
    xy = np.column_stack(((pts[:, 0] - lon) * kx, (pts[:, 1] - lat) * M_PER_DEG))
    if len(xy) == 1:
        return float(np.hypot(*xy[0]))
    a, b = xy[:-1], xy[1:]
    v = b - a
    seg2 = (v**2).sum(axis=1)
    t = np.clip(-(a * v).sum(axis=1) / np.where(seg2 == 0, 1, seg2), 0, 1)
    closest = a + v * t[:, None]
    return float(np.hypot(closest[:, 0], closest[:, 1]).min())


def get(data_dir: Path) -> LocalOSM | None:
    """The index in data_dir, reopened if it has been rebuilt; None if it hasn't been built."""
    path = data_dir / "osm_index.sqlite"
    if not path.exists():
        return None
    mtime = path.stat().st_mtime
    hit = _cache.get(path)
    if not hit or hit[0] != mtime:
        hit = (mtime, LocalOSM(path))
        _cache[path] = hit
    return hit[1]
