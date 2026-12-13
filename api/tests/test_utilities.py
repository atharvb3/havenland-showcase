"""Power lines round a site: a recorded HIFLD transmission-line answer (near Prescott, AZ) and a
mocked Overpass answer in its format (Overpass timed out when the fixtures were made)."""

import httpx
import pytest
import respx
from fastapi.testclient import TestClient

from app.main import create_app
from app.utilities import HIFLD_URL, OSM_LOCAL_SOURCE
from tests.conftest import fixture_json
from tests.test_osm_local import make_index

LAT, LON = 34.6822, -112.5306


@pytest.fixture
def api(settings):
    with respx.mock(assert_all_called=False) as router:
        with TestClient(create_app(settings)) as client:
            yield client, router, settings


def test_reads_transmission_and_local_lines(api):
    client, router, settings = api
    router.get(HIFLD_URL).respond(json=fixture_json("hifld_lines.json"))
    router.post(settings.overpass_url).respond(json=fixture_json("overpass_power_mocked.json"))
    body = client.get("/utilities", params={"lat": LAT, "lon": LON}).json()
    t = body["transmission"]
    assert t["status"] == "ok" and t["lines"][0]["voltage_kv"] == 230
    assert len(t["lines"][0]["points"]) > 2
    local = body["local"]
    assert local["status"] == "ok"
    assert [ln["kind"] for ln in local["lines"]] == ["minor_line"]  # the road isn't a line
    assert local["lines"][0]["voltage_kv"] == pytest.approx(12.47)
    assert {p["kind"] for p in local["points"]} == {"pole", "transformer"}
    # Cached once both answered.
    router.get(HIFLD_URL).mock(side_effect=httpx.ConnectError("down"))
    assert client.get("/utilities", params={"lat": LAT, "lon": LON}).json() == body


def test_a_source_that_fails_is_unknown_not_none(api):
    client, router, settings = api
    router.get(HIFLD_URL).respond(json={"features": []})
    router.post(settings.overpass_url).mock(side_effect=httpx.ReadTimeout(""))
    body = client.get("/utilities", params={"lat": LAT, "lon": LON}).json()
    assert (
        body["transmission"]["status"] == "ok"
        and body["transmission"]["note"] == "None mapped here"
    )
    assert body["local"]["status"] == "unknown"
    assert "ReadTimeout" in body["local"]["note"]


def test_local_lines_come_from_the_index_when_it_holds_power(api):
    client, router, settings = api
    router.get(HIFLD_URL).respond(json={"features": []})
    overpass = router.post(settings.overpass_url).mock(side_effect=httpx.ReadTimeout(""))
    features = [
        ("power:minor_line", "12470;7200", [LON - 0.001, LAT, LON + 0.001, LAT]),
        ("power:pole", None, [LON + 0.001, LAT]),
        ("power:transformer", None, [LON + 0.0015, LAT + 0.0015]),  # a box corner, outside 200 m
        ("road", "Ranch Road", [LON, LAT - 0.01, LON, LAT + 0.01]),
    ]
    make_index(settings.data_dir / "osm_index.sqlite", features, kinds="road,water,power")
    body = client.get("/utilities", params={"lat": LAT, "lon": LON, "radius_m": 200}).json()
    local = body["local"]
    assert overpass.call_count == 0
    assert local["status"] == "ok" and local["source"].startswith(OSM_LOCAL_SOURCE)
    assert "2026-10-07" in local["source"]
    assert [(ln["kind"], ln["voltage_kv"]) for ln in local["lines"]] == [("minor_line", 12.47)]
    assert [p["kind"] for p in local["points"]] == ["pole"]


def test_an_index_built_before_power_still_asks_overpass(api):
    client, router, settings = api
    router.get(HIFLD_URL).respond(json={"features": []})
    overpass = router.post(settings.overpass_url).respond(
        json=fixture_json("overpass_power_mocked.json")
    )
    make_index(settings.data_dir / "osm_index.sqlite", [("road", "R", [LON, LAT, LON, LAT + 0.01])])
    body = client.get("/utilities", params={"lat": LAT, "lon": LON}).json()
    assert overpass.call_count == 1
    assert "Overpass" in body["local"]["source"]
