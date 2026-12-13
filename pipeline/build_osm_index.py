"""Runs in: PowerShell or WSL2, with the API's venv (pip install -r pipeline/requirements.txt):

    api\\.venv\\Scripts\\python pipeline\\build_osm_index.py                 # the pilot states
    api\\.venv\\Scripts\\python pipeline\\build_osm_index.py arizona utah    # any US states

Builds data/osm_index.sqlite: roads, rivers/streams/canals, lakes and springs, and power lines,
poles, towers and transformers, from Geofabrik OpenStreetMap extracts, in an R*Tree, so the Site
Card's "nearest road / water" and the local power lines answer in milliseconds instead of
depending on the public Overpass server (which was often down). Points outside the built states
still fall back to Overpass. Re-run monthly to refresh.

Data: © OpenStreetMap contributors, ODbL (via download.geofabrik.de). Free; ~930 MB of
downloads for the six pilot states, deleted after the build unless --keep-pbf.
"""

import argparse
import sqlite3
import sys
import time
from array import array
from datetime import UTC, datetime
from pathlib import Path

import httpx
import osmium

ROOT = Path(__file__).resolve().parents[1]
GEOFABRIK = "https://download.geofabrik.de/north-america/us/{state}-latest.osm.pbf"
PILOT_STATES = ["arizona", "idaho", "montana", "wyoming", "arkansas", "missouri"]

# Must match api/app/adapters/osm.py's Overpass filters.
ROAD_TYPES = {
    "motorway", "trunk", "primary", "secondary", "tertiary", "unclassified", "residential",
    "service", "track", "living_street", "road",
}  # fmt: skip
WATERWAYS = {"river", "stream", "canal"}
# Must match api/app/utilities.py's Overpass filters. Stored as kind "power:<tag>", with the
# raw voltage tag (volts, e.g. "12470") as the name.
POWER_LINES = {"line", "minor_line"}
POWER_POINTS = {"pole", "tower", "transformer"}
CHUNK = 32  # nodes per stored piece, so R*Tree boxes stay tight on long ways

SCHEMA = """
CREATE TABLE IF NOT EXISTS features (
  id INTEGER PRIMARY KEY, kind TEXT NOT NULL, name TEXT, coords BLOB NOT NULL
);
CREATE VIRTUAL TABLE IF NOT EXISTS features_idx USING rtree(id, minx, maxx, miny, maxy);
CREATE TABLE IF NOT EXISTS coverage (
  region TEXT PRIMARY KEY, minx REAL, maxx REAL, miny REAL, maxy REAL,
  osm_timestamp TEXT, built_at TEXT
);
CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT);
CREATE TABLE IF NOT EXISTS coverage_poly (region TEXT PRIMARY KEY, rings TEXT NOT NULL);
"""
# Each extract's clipping outline (the state plus a small margin): a point inside a state's
# rough box but outside its outline (South Carolina in North Carolina's box) isn't covered.
GEOFABRIK_POLY = "https://download.geofabrik.de/north-america/us/{state}.poly"


def parse_poly(text: str) -> dict:
    """An Osmosis .poly file: {"outer": [ring, ...], "holes": [ring, ...]}, rings of [lon, lat].
    Sections whose name starts with "!" are holes."""
    lines = [ln.strip() for ln in text.splitlines()]
    out: dict = {"outer": [], "holes": []}
    i = 1  # the first line is the polygon's name
    while i < len(lines):
        name = lines[i]
        i += 1
        if not name or name == "END":
            continue
        ring = []
        while i < len(lines) and lines[i] != "END":
            parts = lines[i].split()
            if len(parts) >= 2:
                ring.append([float(parts[0]), float(parts[1])])
            i += 1
        i += 1  # past the section's END
        if len(ring) >= 3:
            out["holes" if name.startswith("!") else "outer"].append(ring)
    return out


def add_polygons(db: sqlite3.Connection, states: list[str]) -> int:
    """Store each built state's outline (from Geofabrik); returns how many were stored."""
    import json

    n = 0
    for state in states:
        try:
            res = httpx.get(
                GEOFABRIK_POLY.format(state=state), timeout=60, follow_redirects=True
            )
            res.raise_for_status()
        except httpx.HTTPError as err:
            print(f"  {state}: no outline ({err}); its box is used", flush=True)
            continue
        poly = parse_poly(res.text)
        if poly["outer"]:
            db.execute("INSERT OR REPLACE INTO coverage_poly VALUES (?, ?)",
                       (state, json.dumps(poly)))  # fmt: skip
            n += 1
    db.commit()
    return n


# What this build holds, so the API never reads an older index's missing power as "no lines".
KINDS = "road,water,power"


def road_kind(tags) -> bool:
    hw = tags.get("highway")
    return bool(hw) and hw.removesuffix("_link") in ROAD_TYPES


def label(tags, kind: str) -> str | None:
    name = tags.get("name") or tags.get("ref")
    if name:
        return name
    if kind == "road":
        return f"{tags.get('highway', 'road').replace('_', ' ')} road"
    return tags.get("waterway") or tags.get("water") or tags.get("natural")


class Collector(osmium.SimpleHandler):
    """Collects (kind, name, [lon, lat, ...]) pieces for roads, water lines/areas, and springs."""

    def __init__(self, sink):
        super().__init__()
        self.sink = sink

    def node(self, n):
        if not n.location.valid():
            return
        if n.tags.get("natural") == "spring":
            self.sink("water", label(n.tags, "water"), [n.location.lon, n.location.lat])
        elif (power := n.tags.get("power")) in POWER_POINTS:
            self.sink(f"power:{power}", None, [n.location.lon, n.location.lat])

    def way(self, w):
        tags = w.tags
        if road_kind(tags):
            kind, name = "road", label(tags, "road")
        elif tags.get("waterway") in WATERWAYS or tags.get("natural") == "water":
            kind, name = "water", label(tags, "water")
        elif (power := tags.get("power")) in POWER_LINES:
            kind, name = f"power:{power}", tags.get("voltage")
        else:
            return
        pts = [
            c
            for n in w.nodes
            if n.location.valid()
            for c in (n.location.lon, n.location.lat)
        ]
        self._emit(kind, name, pts)

    def area(self, a):
        # Lakes mapped as multipolygon relations; closed ways were handled in way().
        if a.from_way() or a.tags.get("natural") != "water":
            return
        name = label(a.tags, "water")
        for ring in a.outer_rings():
            pts = [c for n in ring if n.location.valid() for c in (n.lon, n.lat)]
            self._emit("water", name, pts)

    def _emit(self, kind, name, pts):
        n = len(pts) // 2
        if n == 0:
            return
        if n == 1:
            self.sink(kind, name, pts)
            return
        # Overlapping chunks of CHUNK nodes (sharing one node) keep every segment.
        for start in range(0, n - 1, CHUNK - 1):
            self.sink(kind, name, pts[start * 2 : (start + CHUNK) * 2])


def build_index(pbf_paths: list[tuple[str, Path]], out: Path) -> dict[str, int]:
    out.parent.mkdir(parents=True, exist_ok=True)
    tmp = out.with_suffix(".building")
    tmp.unlink(missing_ok=True)
    db = sqlite3.connect(tmp)
    db.executescript(SCHEMA)
    counts = {"road": 0, "water": 0, "power": 0}
    batch, idx_batch = [], []
    next_id = 1

    def flush():
        db.executemany(
            "INSERT INTO features (id, kind, name, coords) VALUES (?,?,?,?)", batch
        )
        db.executemany("INSERT INTO features_idx VALUES (?,?,?,?,?)", idx_batch)
        batch.clear()
        idx_batch.clear()

    def sink(kind, name, pts):
        nonlocal next_id
        xs, ys = pts[0::2], pts[1::2]
        batch.append((next_id, kind, name, array("f", pts).tobytes()))
        idx_batch.append((next_id, min(xs), max(xs), min(ys), max(ys)))
        counts[kind.split(":")[0]] += 1
        next_id += 1
        if len(batch) >= 50_000:
            flush()

    for region, path in pbf_paths:
        t = time.monotonic()
        header = osmium.io.Reader(
            str(path), osmium.osm.osm_entity_bits.NOTHING
        ).header()
        box = header.box()
        stamp = header.get("osmosis_replication_timestamp", "")
        Collector(sink).apply_file(str(path), locations=True, idx="flex_mem")
        flush()
        if box.valid():
            bl, tr = box.bottom_left, box.top_right
            db.execute(
                "INSERT OR REPLACE INTO coverage VALUES (?,?,?,?,?,?,?)",
                (region, bl.lon, tr.lon, bl.lat, tr.lat, stamp,
                 datetime.now(UTC).isoformat(timespec="seconds")),
            )  # fmt: skip
        db.commit()
        print(f"  {region}: done in {time.monotonic() - t:.0f}s", flush=True)

    db.execute("INSERT OR REPLACE INTO meta VALUES ('kinds', ?)", (KINDS,))
    db.commit()
    add_polygons(db, [region for region, _ in pbf_paths])
    db.close()
    out.unlink(missing_ok=True)
    tmp.rename(out)
    return counts


def download(state: str, dest: Path) -> Path:
    path = dest / f"{state}-latest.osm.pbf"
    if path.exists():
        return path
    dest.mkdir(parents=True, exist_ok=True)
    part = path.with_suffix(".part")
    print(f"Downloading {state}…", flush=True)
    with httpx.stream(
        "GET", GEOFABRIK.format(state=state), follow_redirects=True, timeout=120
    ) as r:
        r.raise_for_status()
        with part.open("wb") as f:
            for chunk in r.iter_bytes(1 << 20):
                f.write(chunk)
    part.rename(path)
    return path


def main(argv: list[str] | None = None) -> None:
    ap = argparse.ArgumentParser(
        description=__doc__, formatter_class=argparse.RawTextHelpFormatter
    )
    ap.add_argument(
        "states", nargs="*", default=PILOT_STATES, help="Geofabrik US state slugs"
    )
    ap.add_argument(
        "--keep-pbf", action="store_true", help="keep downloads in data/osm/"
    )
    ap.add_argument(
        "--out",
        default=str(ROOT / "data" / "osm_index.sqlite"),
        help="where to write the index (build to another file while the app runs, then swap)",
    )
    ap.add_argument(
        "--polygons-only",
        action="store_true",
        help="add the states' outlines to an existing index (no download of the extracts)",
    )
    args = ap.parse_args(argv)

    pbf_dir = ROOT / "data" / "osm"
    out = Path(args.out)
    if args.polygons_only:
        db = sqlite3.connect(out)
        db.executescript(SCHEMA)
        regions = [r[0] for r in db.execute("SELECT region FROM coverage")]
        print(f"Added {add_polygons(db, regions)} of {len(regions)} outlines to {out}")
        db.close()
        return
    pbfs = [(s, download(s, pbf_dir)) for s in args.states]
    print(f"Building {out} from {len(pbfs)} extract(s)…", flush=True)
    counts = build_index(pbfs, out)
    print(
        f"Done: {counts['road']:,} road pieces, {counts['water']:,} water pieces, "
        f"{counts['power']:,} power pieces, "
        f"{out.stat().st_size / 1e6:.0f} MB."
    )
    if not args.keep_pbf:
        for _, p in pbfs:
            p.unlink(missing_ok=True)


if __name__ == "__main__":
    sys.exit(main())
