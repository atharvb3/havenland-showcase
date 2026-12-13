"""Roofs from lidar: a mocked USGS Entwine Point Tiles project holding one LAZ tile of a
synthetic house (a 12 × 8 m gable, ridge east-west, 30°, eaves 3 m over flat ground), written
with laspy/lazrs as USGS's tiles are."""

import io
import json
import math

import laspy
import numpy as np
import pytest
import respx
from fastapi.testclient import TestClient

from app.lidar import measure, merc
from app.main import create_app

LAT, LON = 34.6822, -112.5306
BASE = "https://usgs-lidar-public.s3.amazonaws.com/TEST_Project_2021"
M_PER_DEG = 111_320


def footprint(w=12.0, d=8.0):
    kx = M_PER_DEG * math.cos(math.radians(LAT))
    hw, hd = w / 2, d / 2
    return [
        (LON + u / kx, LAT + v / M_PER_DEG) for u, v in ((-hw, -hd), (hw, -hd), (hw, hd), (-hw, hd))
    ]


def house_points(classify=True):
    """Ground (class 2) round a gable roof (class 6), ~8 points/m², in local metres."""
    rng = np.random.default_rng(1)
    g = rng.uniform(-14, 14, (6000, 2))
    g = g[(np.abs(g[:, 0]) > 6.5) | (np.abs(g[:, 1]) > 4.5)]
    r = rng.uniform([-6, -4], [6, 4], (800, 2))
    ground_z = 1550.0
    roof_z = ground_z + 3 + (4 - np.abs(r[:, 1])) * math.tan(math.radians(30))
    pts = np.vstack([
        np.column_stack((g, np.full(len(g), ground_z), np.full(len(g), 2))),
        np.column_stack((r, roof_z, np.full(len(r), 6 if classify else 1))),
    ])  # fmt: skip
    return pts


def laz_bytes(local):
    """Local metres -> Web Mercator, as one LAZ file."""
    cx, cy = merc(LON, LAT)
    k = 1 / math.cos(math.radians(LAT))
    header = laspy.LasHeader(point_format=6, version="1.4")
    header.scales = [0.01, 0.01, 0.01]
    header.offsets = [cx, cy, 0]
    las = laspy.LasData(header)
    las.x = cx + local[:, 0] * k
    las.y = cy + local[:, 1] * k
    las.z = local[:, 2]
    las.classification = local[:, 3].astype(np.uint8)
    buf = io.BytesIO()
    las.write(buf, do_compress=True)
    return buf.getvalue()


@pytest.fixture
def api(settings):
    cx, cy = merc(LON, LAT)
    cube = [cx - 5000, cy - 5000, -1000, cx + 5000, cy + 5000, 9000]
    (settings.data_dir / "lidar_projects.json").write_text(json.dumps({"projects": [
        {"name": "TEST_Project_2021", "url": f"{BASE}/ept.json", "bounds": cube, "points": 1,
         "srs": "EPSG:3857"},
        {"name": "Elsewhere_2023", "url": "https://x.invalid/ept.json",
         "bounds": [0, 0, 0, 1, 1, 1], "points": 1, "srs": "EPSG:3857"},
    ]}))  # fmt: skip
    with respx.mock(assert_all_called=False) as router:
        router.get(f"{BASE}/ept.json").respond(json={"bounds": cube, "span": 128})
        router.get(f"{BASE}/ept-hierarchy/0-0-0-0.json").respond(json={"0-0-0-0": 7000})
        tile = router.get(f"{BASE}/ept-data/0-0-0-0.laz").respond(content=laz_bytes(house_points()))
        with TestClient(create_app(settings)) as client:
            yield client, tile


def test_measures_a_gable_roof_from_the_point_cloud(api):
    client, tile = api
    body = client.post("/lidar/roof", json={"footprint": footprint()}).json()
    assert (
        body["status"] == "ok" and body["dataset"] == "TEST_Project_2021" and body["year"] == 2021
    )
    assert body["classified"] is True and body["ground_m"] == pytest.approx(1550, abs=0.05)
    assert body["kind"] == "gable"
    assert body["pitch_deg"] == pytest.approx(30, abs=2)
    assert body["eave_height_m"] == pytest.approx(3.1, abs=0.3)
    assert body["ridge_height_m"] == pytest.approx(3 + 4 * math.tan(math.radians(30)), abs=0.2)
    assert body["ridge_bearing_deg"] in (90, 270, 89, 91)  # east-west
    # Cached: the tile isn't read twice.
    assert client.post("/lidar/roof", json={"footprint": footprint()}).json() == body
    assert tile.call_count == 1


def test_unknown_where_theres_no_lidar_or_no_index(api, settings):
    client, _ = api
    far = [(-100.0, 40.0), (-100.0, 40.001), (-99.999, 40.001)]
    assert client.post("/lidar/roof", json={"footprint": far}).json()["status"] == "unknown"
    (settings.data_dir / "lidar_projects.json").unlink()
    body = client.post("/lidar/roof", json={"footprint": footprint()}).json()
    assert body["status"] == "unknown" and "build_lidar_index.py" in body["note"]


def test_shapes_flat_and_hip_and_unclassified_points():
    ring = np.array([(-6, -4), (6, -4), (6, 4), (-6, 4)], dtype=float)
    rng = np.random.default_rng(2)
    g = rng.uniform(-14, 14, (3000, 2))
    g = g[(np.abs(g[:, 0]) > 6.5) | (np.abs(g[:, 1]) > 4.5)]
    r = rng.uniform([-6, -4], [6, 4], (900, 2))
    ground = np.column_stack((g, np.zeros(len(g)), np.full(len(g), 2)))

    def roof(z, cls=6):
        return np.vstack([ground, np.column_stack((r, z, np.full(len(r), cls)))])

    flat = measure(ring, roof(np.full(len(r), 3.5)), True)
    assert flat["kind"] == "flat" and flat["ridge_height_m"] == pytest.approx(3.5, abs=0.05)
    edge = np.minimum(4 - np.abs(r[:, 1]), 6 - np.abs(r[:, 0]))
    hip = measure(ring, roof(3 + edge * math.tan(math.radians(25)), cls=1), False)
    assert hip["kind"] == "hip" and hip["pitch_deg"] == pytest.approx(25, abs=2)
