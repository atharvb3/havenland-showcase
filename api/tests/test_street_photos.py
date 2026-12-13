"""Street photos round a building: a mocked Mapillary API v4 answer in its documented shape
(no token here to record one)."""

import dataclasses

import httpx
import pytest
import respx
from fastapi.testclient import TestClient

from app.main import create_app
from app.photos_street import URL

LAT, LON = 34.6822, -112.5306
KX = 111_320 * 0.8224  # m per degree of longitude here

ANSWER = {
    "data": [
        # 20 m south of the point, looking north at it.
        {"id": "111", "captured_at": 1690000000000, "compass_angle": 2.0,
         "computed_geometry": {"type": "Point", "coordinates": [LON, LAT - 20 / 111_320]},
         "thumb_1024_url": "https://scontent.example/111.jpg", "creator": {"username": "ann"}},
        # 10 m east, looking east (away).
        {"id": "222", "captured_at": 1690000000000, "compass_angle": 90.0,
         "geometry": {"type": "Point", "coordinates": [LON + 10 / KX, LAT]},
         "thumb_1024_url": "https://scontent.example/222.jpg", "creator": {"username": "bo"}},
        # Out of reach, and one without a picture.
        {"id": "333", "compass_angle": 0, "geometry": {"coordinates": [LON, LAT - 0.01]},
         "thumb_1024_url": "https://scontent.example/333.jpg"},
        {"id": "444", "geometry": {"coordinates": [LON, LAT]}},
    ]
}  # fmt: skip


@pytest.fixture
def api(settings):
    s = dataclasses.replace(settings, mapillary_token="MLY|test")
    with respx.mock(assert_all_called=False) as router:
        with TestClient(create_app(s)) as client:
            yield client, router


def test_photos_facing_the_building_come_first(api):
    client, router = api
    route = router.get(URL).respond(json=ANSWER)
    body = client.get("/street-photos", params={"lat": LAT, "lon": LON}).json()
    assert body["status"] == "ok"
    assert [p["id"] for p in body["photos"]] == ["111", "222"]
    first = body["photos"][0]
    assert first["facing"] is True and first["distance_m"] == pytest.approx(20, abs=0.5)
    assert first["page_url"].endswith("pKey=111") and first["creator"] == "ann"
    assert first["captured_at"] == "2023-07-22"
    assert body["photos"][1]["facing"] is False
    assert route.calls[0].request.url.params["access_token"] == "MLY|test"
    # Cached.
    router.get(URL).mock(side_effect=httpx.ConnectError("down"))
    assert client.get("/street-photos", params={"lat": LAT, "lon": LON}).json() == body


def test_unknown_without_a_token_or_an_answer(api, settings):
    client, router = api
    router.get(URL).mock(side_effect=httpx.ReadTimeout(""))
    down = client.get("/street-photos", params={"lat": LAT, "lon": LON}).json()
    assert down["status"] == "unknown" and "ReadTimeout" in down["note"]
    with TestClient(create_app(settings)) as plain:
        body = plain.get("/street-photos", params={"lat": LAT, "lon": LON}).json()
    assert body["status"] == "unknown" and "MAPILLARY_TOKEN" in body["note"]
