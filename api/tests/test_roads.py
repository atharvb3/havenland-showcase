"""Roads as lines for lot frontage: the local OSM index where it's built, Overpass elsewhere."""

import httpx
import respx
from fastapi.testclient import TestClient

from app.main import create_app
from tests.conftest import LAT, LON, fixture_json
from tests.test_osm_local import FEATURES, make_index


def test_roads_from_the_local_index(settings):
    make_index(settings.data_dir / "osm_index.sqlite", FEATURES)
    with respx.mock(assert_all_called=False) as router:
        overpass = router.post(settings.overpass_url)
        with TestClient(create_app(settings)) as client:
            body = client.get("/roads", params={"lat": LAT, "lon": LON, "radius_m": 600}).json()
    assert not overpass.called
    assert [r["name"] for r in body["roads"]] == ["Ranch Road"]  # AZ-69 is ~4.6 km off
    assert abs(body["roads"][0]["points"][0][0] - (LON + 0.001)) < 1e-5  # stored as float32
    assert "local" in body["source"]


def test_roads_from_overpass_outside_the_index(settings):
    with respx.mock(assert_all_called=False) as router:
        router.post(settings.overpass_url).respond(json=fixture_json("overpass_near.json"))
        with TestClient(create_app(settings)) as client:
            body = client.get("/roads", params={"lat": LAT, "lon": LON}).json()
    assert body["roads"] and all(len(r["points"]) >= 2 for r in body["roads"])
    assert "Overpass" in body["source"]


def test_roads_unavailable_is_an_error(settings):
    with respx.mock(assert_all_called=False) as router:
        router.post(settings.overpass_url).mock(side_effect=httpx.ConnectError("down"))
        with TestClient(create_app(settings)) as client:
            res = client.get("/roads", params={"lat": LAT, "lon": LON})
    assert res.status_code == 502
