"""Index builder against a tiny hand-written OSM file.

Run: api\\.venv\\Scripts\\python -m pytest pipeline\\tests
"""

import sqlite3
import sys
from array import array
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import build_osm_index as b  # noqa: E402

# A road running east-west, a footpath (ignored), a stream, and a spring near 34.62, -112.31.
OSM = """<?xml version="1.0" encoding="UTF-8"?>
<osm version="0.6" generator="test">
  <bounds minlat="34.6" minlon="-112.4" maxlat="34.7" maxlon="-112.2"/>
  <node id="1" lat="34.6210" lon="-112.3200" version="1"/>
  <node id="2" lat="34.6210" lon="-112.3000" version="1"/>
  <node id="3" lat="34.6150" lon="-112.3200" version="1"/>
  <node id="4" lat="34.6150" lon="-112.3000" version="1"/>
  <node id="5" lat="34.6300" lon="-112.3200" version="1"/>
  <node id="6" lat="34.6300" lon="-112.3000" version="1"/>
  <node id="7" lat="34.6100" lon="-112.3100" version="1">
    <tag k="natural" v="spring"/>
  </node>
  <node id="8" lat="34.6400" lon="-112.3200" version="1">
    <tag k="power" v="pole"/>
  </node>
  <node id="9" lat="34.6400" lon="-112.3000" version="1">
    <tag k="power" v="transformer"/>
  </node>
  <node id="20" lat="34.6500" lon="-112.3100" version="1">
    <tag k="power" v="substation"/>
  </node>
  <way id="10" version="1">
    <nd ref="1"/><nd ref="2"/>
    <tag k="highway" v="track"/><tag k="name" v="Ranch Road"/>
  </way>
  <way id="11" version="1">
    <nd ref="3"/><nd ref="4"/>
    <tag k="highway" v="footway"/>
  </way>
  <way id="12" version="1">
    <nd ref="5"/><nd ref="6"/>
    <tag k="waterway" v="stream"/><tag k="name" v="Lynx Creek"/>
  </way>
  <way id="13" version="1">
    <nd ref="8"/><nd ref="9"/>
    <tag k="power" v="minor_line"/><tag k="voltage" v="12470"/>
  </way>
  <way id="14" version="1">
    <nd ref="5"/><nd ref="8"/>
    <tag k="power" v="cable"/>
  </way>
</osm>
"""


def test_builds_roads_water_and_coverage(tmp_path):
    src = tmp_path / "test.osm"
    src.write_text(OSM)
    out = tmp_path / "osm_index.sqlite"
    counts = b.build_index([("test", src)], out)
    # Footway, buried cable and substation skipped; stream + spring kept; line, pole, transformer.
    assert counts == {"road": 1, "water": 2, "power": 3}

    db = sqlite3.connect(out)
    rows = {
        name: (kind, array("f", blob).tolist())
        for kind, name, blob in db.execute("SELECT kind, name, coords FROM features")
    }
    assert rows["Ranch Road"][0] == "road"
    assert rows["Lynx Creek"][0] == "water"
    assert rows["spring"][1] == pytest.approx([-112.31, 34.61], abs=1e-5)
    assert rows["12470"][0] == "power:minor_line"  # the voltage tag kept as the name
    kinds = {k for (k,) in db.execute("SELECT kind FROM features WHERE kind LIKE 'power:%'")}
    assert kinds == {"power:minor_line", "power:pole", "power:transformer"}
    assert db.execute("SELECT value FROM meta WHERE key='kinds'").fetchone()[0] == b.KINDS
    box = db.execute("SELECT minx, maxx, miny, maxy FROM coverage WHERE region='test'").fetchone()
    assert box == (-112.4, -112.2, 34.6, 34.7)
    hits = db.execute(
        "SELECT count(*) FROM features_idx WHERE maxx >= -112.32 AND minx <= -112.30"
        " AND maxy >= 34.62 AND miny <= 34.622"
    ).fetchone()[0]
    assert hits == 1  # just the road


def test_long_ways_are_chunked_without_losing_segments(tmp_path):
    pieces = []
    collector = b.Collector(lambda kind, name, pts: pieces.append(pts))
    pts = [float(i) for i in range(2 * 70)]  # 70 nodes
    collector._emit("road", "long", pts)
    assert all(len(p) // 2 <= b.CHUNK for p in pieces)
    # Consecutive pieces share their boundary node, so no segment is dropped.
    for a, c in zip(pieces, pieces[1:], strict=False):
        assert a[-2:] == c[:2]
    assert pieces[0][:2] == pts[:2] and pieces[-1][-2:] == pts[-2:]


def test_a_geofabrik_outline_with_a_hole():
    text = (
        "vermont\n1\n   -73.0  42.0\n   -71.0  42.0\n   -71.0  45.0\n   -73.0  45.0\nEND\n"
        "!2\n   -72.2  43.0\n   -72.0  43.0\n   -72.0  43.2\nEND\nEND\n"
    )
    poly = b.parse_poly(text)
    assert len(poly["outer"]) == 1 and len(poly["outer"][0]) == 4
    assert len(poly["holes"]) == 1 and poly["holes"][0][0] == [-72.2, 43.0]
