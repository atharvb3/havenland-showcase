"""Nearest road / water from the local OSM index; Overpass only outside the built states."""

import sqlite3
from array import array

import respx

from app.adapters import osm, osm_local
from tests.conftest import LAT, LON, fixture_json

SCHEMA = """
CREATE TABLE features (id INTEGER PRIMARY KEY, kind TEXT NOT NULL, name TEXT, coords BLOB NOT NULL);
CREATE VIRTUAL TABLE features_idx USING rtree(id, minx, maxx, miny, maxy);
CREATE TABLE coverage (region TEXT PRIMARY KEY, minx REAL, maxx REAL, miny REAL, maxy REAL,
                       osm_timestamp TEXT, built_at TEXT);
"""


def make_index(path, features, coverage=("arizona", -115.0, -109.0, 31.3, 37.0), kinds=None):
    db = sqlite3.connect(path)
    db.executescript(SCHEMA)
    if kinds:  # newer builds record what they hold
        db.execute("CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT)")
        db.execute("INSERT INTO meta VALUES ('kinds', ?)", (kinds,))
    for i, (kind, name, pts) in enumerate(features, 1):
        xs, ys = pts[0::2], pts[1::2]
        db.execute(
            "INSERT INTO features VALUES (?,?,?,?)", (i, kind, name, array("f", pts).tobytes())
        )
        db.execute(
            "INSERT INTO features_idx VALUES (?,?,?,?,?)", (i, min(xs), max(xs), min(ys), max(ys))
        )
    db.execute(
        "INSERT INTO coverage VALUES (?,?,?,?,?,?,?)",
        (*coverage, "2026-10-07T20:21:02Z", "2026-10-08T22:00:00+00:00"),
    )
    db.commit()
    db.close()


FEATURES = [
    # A track 0.001° east of the point, running north-south: ~91.6 m away, mid-segment.
    ("road", "Ranch Road", [LON + 0.001, LAT - 0.01, LON + 0.001, LAT + 0.01]),
    # A farther highway.
    ("road", "AZ-69", [LON - 0.05, LAT - 0.05, LON - 0.05, LAT + 0.05]),
    # A spring ~3.3 km north: found only after widening past the 1.5 km near radius.
    ("water", "spring", [LON, LAT + 0.03]),
]


def test_nearest_measures_to_segments_and_widens(tmp_path):
    make_index(tmp_path / "osm_index.sqlite", FEATURES)
    local = osm_local.get(tmp_path)
    assert local.covers(LAT, LON).region == "arizona"
    assert local.covers(45.0, -100.0) is None

    d, name = local.nearest(LAT, LON, "road", [400, 2500, 5000])
    assert name == "Ranch Road" and 90 < d < 93
    d, name = local.nearest(LAT, LON, "water", [1500, 5000, 10000])
    assert name == "spring" and 3300 < d < 3400
    assert local.nearest(LAT, LON, "water", [1500]) is None


@respx.mock
async def test_covered_points_never_touch_overpass(client, settings):
    make_index(settings.data_dir / "osm_index.sqlite", FEATURES)
    overpass = respx.post(settings.overpass_url).respond(json={"elements": []})
    result = await osm.fetch(client, LAT, LON, settings)
    assert overpass.call_count == 0
    v = result.value
    assert v.road_name == "Ranch Road" and v.road_km == 0.09
    assert v.water_name == "spring" and v.water_km == 3.34
    assert v.town == "Prescott Valley, AZ"
    assert result.source == osm.SOURCE_LOCAL
    assert "local extract of Arizona (OSM data as of 2026-10-07)" in result.note


@respx.mock
async def test_points_outside_the_extract_use_overpass(client, settings, monkeypatch):
    monkeypatch.setattr(osm, "_backoff_until", 0.0)
    make_index(
        settings.data_dir / "osm_index.sqlite", FEATURES, ("idaho", -117.3, -111.0, 42.0, 49.0)
    )
    overpass = respx.post(settings.overpass_url).respond(json=fixture_json("overpass_near.json"))
    result = await osm.fetch(client, LAT, LON, settings)
    assert overpass.call_count == 1
    assert result.source == osm.SOURCE
    assert result.value.road_name == "East Volcano Drive"


def test_index_is_reopened_after_a_rebuild(tmp_path):
    path = tmp_path / "osm_index.sqlite"
    make_index(path, FEATURES)
    first = osm_local.get(tmp_path)
    assert osm_local.get(tmp_path) is first
    path.unlink()
    make_index(path, FEATURES, ("wyoming", -111.1, -104.0, 41.0, 45.0))
    import os

    later = path.stat().st_mtime + 5  # make sure the rebuild looks newer
    os.utime(path, (later, later))
    assert osm_local.get(tmp_path).coverage[0].region == "wyoming"
    assert osm_local.get(tmp_path / "missing") is None


def _ring_pieces(cx, cy, r, n=40, chunk=8):
    """A lake shore around (cx, cy), stored the way the build stores it: overlapping pieces."""
    import math

    pts = [(cx + r * math.cos(2 * math.pi * i / n), cy + r * math.sin(2 * math.pi * i / n))
           for i in range(n + 1)]  # fmt: skip
    return [[c for p in pts[s : s + chunk] for c in p] for s in range(0, n, chunk - 1)]


def test_a_point_in_a_lake_is_on_the_water_and_a_river_is_not(tmp_path):
    lake = [("water", "Flathead Lake", p) for p in _ring_pieces(LON, LAT, 0.06)]
    # A river running past the point to the east crosses the east ray once: not enough.
    river = ("water", "Granite Creek", [LON + 0.01, LAT - 0.2, LON + 0.01, LAT + 0.2])
    make_index(tmp_path / "osm_index.sqlite", [river, *lake])
    local = osm_local.get(tmp_path)
    assert local.water_at(LAT, LON) == "Flathead Lake"
    assert local.water_at(LAT, LON + 0.1) is None  # ashore, east of the lake


@respx.mock
async def test_the_card_says_the_point_is_on_water(client, settings):
    lake = [("water", "Flathead Lake", p) for p in _ring_pieces(LON, LAT, 0.06)]
    make_index(settings.data_dir / "osm_index.sqlite", [*FEATURES, *lake])
    result = await osm.fetch(client, LAT, LON, settings)
    v = result.value
    assert v.on_water is True and v.water_km == 0 and v.water_name == "Flathead Lake"
    assert result.note.startswith("The point is on open water (Flathead Lake)")


def test_overpass_lake_polygon_contains_the_point():
    corners = ((-0.05, -0.05), (0.05, -0.05), (0.05, 0.05), (-0.05, 0.05), (-0.05, -0.05))
    ring = [{"lat": LAT + dy, "lon": LON + dx} for dx, dy in corners]
    lake = {
        "type": "way",
        "tags": {"natural": "water", "name": "Lake Pend Oreille"},
        "geometry": ring,
    }
    stream = {"type": "way", "tags": {"waterway": "stream"}, "geometry": ring[:2]}
    found = osm.nearest(LAT, LON, [stream, lake])
    assert found["water"] == (0.0, "Lake Pend Oreille") and "on_water" in found
    away = osm.nearest(LAT + 0.2, LON, [lake])
    assert "on_water" not in away and away["water"][0] > 10_000


def test_coverage_follows_the_states_outline_not_its_box():
    from app.adapters.osm_local import Coverage, LocalOSM, in_poly

    nc = {"outer": [[[-84.3, 35.0], [-75.5, 35.0], [-75.5, 36.6], [-84.3, 36.6]]], "holes": []}
    assert in_poly(-81.5, 36.3, nc) and not in_poly(-81.0, 34.0, nc)
    local = LocalOSM.__new__(LocalOSM)
    local.coverage = [Coverage("north-carolina", -84.3, -73.7, 32.5, 36.6, "")]
    local.polys = {"north-carolina": nc}
    assert local.covers(36.3, -81.5).region == "north-carolina"
    assert local.covers(34.0, -81.0) is None  # South Carolina, inside the box
    local.polys = {}  # an older index: the box is all it has
    assert local.covers(34.0, -81.0).region == "north-carolina"
