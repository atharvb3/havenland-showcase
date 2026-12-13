"""Nearest ER and fire station by road (recorded Overpass and OSRM answers near Bozeman, MT)."""

import httpx
import respx

from app import emergency
from tests.conftest import fixture_json

OVERPASS = "https://overpass.test/api/interpreter"
LAT, LON = 45.75, -111.15


async def test_nearest_er_and_station_by_drive_time(client, tmp_path):
    with respx.mock as router:
        ov = router.post(OVERPASS).respond(json=fixture_json("overpass_emergency_gallatin.json"))
        table = router.get(url__startswith=f"{emergency.OSRM_URL}/table/v1/driving/").respond(
            json=fixture_json("osrm_table_gallatin.json")
        )
        r = await emergency.emergency_at(client, tmp_path, OVERPASS, LAT, LON)
        again = await emergency.emergency_at(client, tmp_path, OVERPASS, LAT, LON)
    assert ov.call_count == 1 and table.call_count == 1 and again == r
    assert r.routed and r.er and r.er.name == "Bozeman Deaconess Hospital"
    assert (r.er.drive_min, r.er.drive_km) == (19.4, 21.26)
    # An untagged hospital nearer by road isn't taken as an ER.
    assert r.hospitals[0].er is None and r.hospitals[0].drive_min == 7.8
    assert r.fire and r.fire.name == "Central Valley Fire District Station 1"
    assert r.fire.drive_min == 6.5 and r.iso_unprotected is False
    assert table.calls[0].request.url.params["sources"] == "0"


def test_training_sites_psychiatric_hospitals_and_no_er_are_left_out():
    els = [
        {"type": "node", "id": 1, "lat": 45.0, "lon": -111.0,
         "tags": {"amenity": "fire_station", "name": "Fire Training Facility"}},
        {"type": "node", "id": 2, "lat": 45.0, "lon": -111.0,
         "tags": {"amenity": "hospital", "name": "State Psychiatric Hospital"}},
        {"type": "node", "id": 3, "lat": 45.0, "lon": -111.0,
         "tags": {"amenity": "hospital", "name": "Clinic", "emergency": "no"}},
        {"type": "way", "id": 4, "center": {"lat": 45.01, "lon": -111.0},
         "tags": {"amenity": "fire_station", "name": "Station 2"}},
        {"type": "node", "id": 5, "lat": 45.02, "lon": -111.0,
         "tags": {"amenity": "fire_station", "name": "station 2"}},
    ]  # fmt: skip
    found = emergency.places(els, 45.0, -111.0)
    assert [(p.name, p.osm) for p in found] == [("Station 2", "way/4")]


def test_far_station_is_iso_unprotected_and_no_er_tag_says_so():
    h = emergency.Place(kind="hospital", name="County Hospital", lat=0, lon=0, straight_km=40,
                        drive_km=52.0, drive_min=41.0, osm="way/1")  # fmt: skip
    f = emergency.Place(kind="fire_station", name="VFD", lat=0, lon=0, straight_km=9,
                        drive_km=12.5, drive_min=11.0, osm="node/2")  # fmt: skip
    r = emergency.summarize([h], [f], True, "now")
    assert r.er is None and r.iso_unprotected is True and "tagged as having an emergency" in r.note
    none = emergency.summarize([], [], True, "now")
    assert none.iso_unprotected is True and "No fire station mapped" in none.note


async def test_router_down_leaves_drive_times_unknown_and_isnt_kept(client, tmp_path):
    with respx.mock as router:
        router.post(OVERPASS).respond(json=fixture_json("overpass_emergency_gallatin.json"))
        router.get(url__startswith=emergency.OSRM_URL).mock(side_effect=httpx.ReadTimeout(""))
        r = await emergency.emergency_at(client, tmp_path, OVERPASS, LAT, LON)
    assert not r.routed and r.er is None and r.fire is None and r.iso_unprotected is None
    assert r.hospitals and all(p.drive_min is None for p in r.hospitals)
    assert "drive times are unknown" in r.note and not (tmp_path / "emergency").exists()


async def test_overpass_down_is_unknown(client, tmp_path):
    with respx.mock as router:
        router.post(OVERPASS).respond(429, text="<html><title>Too Many Requests</title></html>")
        r = await emergency.emergency_at(client, tmp_path, OVERPASS, LAT, LON)
    assert not r.hospitals and not r.routed and "didn't answer" in r.note
