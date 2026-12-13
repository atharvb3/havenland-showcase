"""Parcel slope analysis: the maths on known shapes, and the endpoint with a mocked DEM."""

import numpy as np
import pytest
from fastapi.testclient import TestClient

from app import terrain
from app.main import create_app
from tests.conftest import LAT, LON


def test_slope_of_a_known_plane():
    z = np.add.outer(np.zeros(20), np.arange(20) * 3 * 0.1)  # 10% rise to the east, 3 m cells
    s = terrain.slope_degrees(z, 3, 3)
    assert np.allclose(s, np.degrees(np.arctan(0.1)))


def test_inside_matches_an_l_shape():
    ell = [(0, 0), (2, 0), (2, 1), (1, 1), (1, 2), (0, 2)]
    xs = np.array([0.5, 1.5, 1.5, 3.0])
    ys = np.array([1.5, 0.5, 1.5, 0.5])
    assert terrain.inside(ell, xs, ys).tolist() == [True, True, False, False]


def test_breakdown_counts_classes_and_buildable_area():
    slope = np.array([[2.0, 10.0], [20.0, 40.0]])
    b = terrain.breakdown(slope, np.ones_like(slope, dtype=bool), 9.0)
    assert b["shares"] == [0.25, 0.25, 0.25, 0.25]
    assert b["area_m2"] == 36 and b["buildable_m2"] == 18
    with pytest.raises(terrain.LandError):
        terrain.breakdown(slope, np.zeros_like(slope, dtype=bool), 9.0)


@pytest.fixture
def api(settings, monkeypatch):
    calls = []

    async def fake_3dep(client, box, n):
        calls.append((box, n))
        # West half flat, east half rising 1 m per metre (45°), in the box's own metres.
        z = np.zeros((n, n), dtype=np.float32)
        cell = (box[2] - box[0]) * terrain.M_PER_DEG * np.cos(np.radians(LAT)) / (n - 1)
        for c in range(n // 2, n):
            z[:, c] = (c - n // 2) * cell
        return z

    monkeypatch.setattr(terrain, "fetch_3dep", fake_3dep)
    with TestClient(create_app(settings)) as c:
        c.calls = calls
        yield c


def square(lat, lon, side_m):
    d = side_m / 2 / terrain.M_PER_DEG
    e = d / np.cos(np.radians(lat))
    return [(lon - e, lat - d), (lon + e, lat - d), (lon + e, lat + d), (lon - e, lat + d)]


def test_parcel_slope_endpoint_and_cache(api):
    site = api.post("/sites", json={"name": "Lot", "lat": LAT, "lon": LON}).json()
    assert api.get(f"/sites/{site['id']}/parcel/slope").status_code == 404
    api.patch(f"/sites/{site['id']}", json={"boundary": square(LAT, LON, 200)})
    res = api.get(f"/sites/{site['id']}/parcel/slope")
    assert res.status_code == 200
    b = res.json()
    # Half flat (gentle), half 45° (very steep), give or take the middle column.
    assert b["shares"][0] == pytest.approx(0.5, abs=0.03)
    assert b["shares"][3] == pytest.approx(0.5, abs=0.03)
    assert b["area_m2"] == pytest.approx(40_000, rel=0.05)
    assert b["cell_m"] == pytest.approx(3, abs=0.2) and "3DEP" in b["source"]
    # Cached per boundary: no second elevation request.
    api.get(f"/sites/{site['id']}/parcel/slope")
    assert len(api.calls) == 1
