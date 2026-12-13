"""Flood and wetland outlines for the buildable-area map (recorded FEMA NFHL and USFWS NWI
responses, Lafourche area, Louisiana)."""

import httpx
import pytest
import respx
from fastapi.testclient import TestClient

from app.constraints import FLOOD_URL, WETLAND_URL, clip
from app.main import create_app
from tests.conftest import fixture_json

LAT, LON = 29.995, -91.005


@pytest.fixture
def api(settings):
    with respx.mock(assert_all_called=False) as router:
        with TestClient(create_app(settings)) as client:
            yield client, router


def test_reads_flood_and_wetland_outlines_clipped_to_the_site(api):
    client, router = api
    router.get(FLOOD_URL).respond(json=fixture_json("constraints_flood.json"))
    router.get(WETLAND_URL).respond(json=fixture_json("constraints_wetlands.json"))
    body = client.get("/constraints", params={"lat": LAT, "lon": LON, "radius_m": 300}).json()
    assert body["flood"]["status"] == "ok" and body["wetlands"]["status"] == "ok"
    flood = body["flood"]["areas"]
    assert flood and flood[0]["label"].startswith("Flood zone A")
    assert body["wetlands"]["areas"][0]["label"].startswith("Riverine")
    # Every point is inside the ~300 m box round the site.
    for area in flood + body["wetlands"]["areas"]:
        for ring in area["rings"]:
            for x, y in ring:
                assert abs(x - LON) < 0.0032 and abs(y - LAT) < 0.0028
    # The second call comes from the cache.
    router.get(FLOOD_URL).mock(side_effect=httpx.ConnectError("down"))
    again = client.get("/constraints", params={"lat": LAT, "lon": LON, "radius_m": 300}).json()
    assert again["flood"]["areas"] == flood


def test_a_source_that_fails_is_unknown_not_clear(api):
    client, router = api
    router.get(FLOOD_URL).mock(side_effect=httpx.ConnectError("down"))
    router.get(WETLAND_URL).respond(json={"features": []})
    body = client.get("/constraints", params={"lat": LAT, "lon": LON}).json()
    assert body["flood"]["status"] == "unknown" and "Couldn't reach" in body["flood"]["note"]
    assert body["wetlands"] == {**body["wetlands"], "status": "ok", "areas": []}
    assert body["wetlands"]["note"] == "None mapped here"
    # Not cached while one source is down.
    router.get(FLOOD_URL).respond(json={"features": []})
    assert (
        client.get("/constraints", params={"lat": LAT, "lon": LON}).json()["flood"]["status"]
        == "ok"
    )


def test_outside_the_us_is_unknown(api):
    client, _ = api
    body = client.get("/constraints", params={"lat": 48.85, "lon": 2.35}).json()
    assert body["flood"]["status"] == "unknown" == body["wetlands"]["status"]


def test_clip_to_a_box():
    square = [(0, 0), (10, 0), (10, 10), (0, 10)]
    cut = clip(square, (2, 2, 4, 4))
    area = (
        abs(
            sum(
                x0 * y1 - x1 * y0 for (x0, y0), (x1, y1) in zip(cut, cut[1:] + cut[:1], strict=True)
            )
        )
        / 2
    )
    assert area == pytest.approx(4)
    assert all(2 <= x <= 4 and 2 <= y <= 4 for x, y in cut)
    assert clip([(20, 20), (30, 20), (30, 30)], (0, 0, 10, 10)) == []
