"""Design storm depths from NOAA Atlas 14 (recorded PFDS answers: a point near Prescott, AZ, and
one in Portland, OR, which Atlas 14 doesn't cover)."""

import httpx
import pytest
import respx
from fastapi.testclient import TestClient

from app.main import create_app
from app.rainfall import URL, parse
from tests.conftest import FIXTURES

LAT, LON = 34.6822, -112.5306


@pytest.fixture
def api(settings):
    with respx.mock(assert_all_called=False) as router:
        with TestClient(create_app(settings)) as client:
            yield client, router


def recorded(name: str) -> str:
    return (FIXTURES / name).read_text(encoding="utf-8")


def test_parses_the_depth_table():
    r = parse(recorded("atlas14_prescott.csv"))
    assert r.status == "ok" and r.project_area == "Southwest"
    assert r.volume.startswith("NOAA Atlas 14 Volume 1")
    assert r.aris == [1, 2, 5, 10, 25, 50, 100, 200, 500, 1000]
    by = {d.label: d for d in r.durations}
    assert (
        by["5-min"].minutes == 5 and by["24-hr"].minutes == 1440 and by["60-day"].minutes == 86400
    )
    # The 10-year, 24-hour storm at Prescott: 2.81 in.
    assert by["24-hr"].depths_mm[r.aris.index(10)] == pytest.approx(2.81 * 25.4, abs=0.05)
    # Depths grow with the recurrence interval.
    assert by["24-hr"].depths_mm == sorted(by["24-hr"].depths_mm)


def test_outside_atlas_14_is_unknown_with_noaas_reason():
    r = parse(recorded("atlas14_outside.txt"))
    assert r.status == "unknown" and "not within a project area" in r.note
    assert parse("<html>oops</html>").status == "unknown"


def test_endpoint_caches_answers_not_outages(api):
    client, router = api
    route = router.get(URL).respond(text=recorded("atlas14_prescott.csv"))
    body = client.get("/rainfall", params={"lat": LAT, "lon": LON}).json()
    assert body["status"] == "ok" and body["source"].startswith("NOAA Atlas 14")
    assert route.calls.last.request.url.params["units"] == "english"
    route.mock(side_effect=httpx.ConnectError("down"))
    assert client.get("/rainfall", params={"lat": LAT, "lon": LON}).json()["status"] == "ok"
    # Another point while NOAA is down: unknown, and not remembered.
    down = client.get("/rainfall", params={"lat": 35.0, "lon": -112.0}).json()
    assert down["status"] == "unknown" and "Couldn't reach" in down["note"]
    route.mock(return_value=httpx.Response(200, text=recorded("atlas14_prescott.csv")))
    assert client.get("/rainfall", params={"lat": 35.0, "lon": -112.0}).json()["status"] == "ok"


def test_outside_the_us_needs_no_call(api):
    client, router = api
    route = router.get(URL).respond(text="")
    body = client.get("/rainfall", params={"lat": 48.85, "lon": 2.35}).json()
    assert body["status"] == "unknown" and "US only" in body["note"]
    assert not route.called
