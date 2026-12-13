"""Nearest road / water (Overpass, mocked with a recorded response) and town (GeoNames)."""

import pytest
import respx

from app.adapters import osm, towns
from app.adapters.base import Uncacheable
from tests.conftest import LAT, LON, fixture_bytes, fixture_json


@pytest.fixture(autouse=True)
def no_backoff(monkeypatch):
    monkeypatch.setattr(osm, "_backoff_until", 0.0)


def test_distance_to_segment_not_just_vertices():
    # A road running north-south 0.001° east of the point: the closest spot is mid-segment.
    path = [[(LAT - 0.01, LON + 0.001), (LAT + 0.01, LON + 0.001)]]
    d = osm.distance_m(LAT, LON, path)
    assert 90 < d < 93  # 0.001° of longitude at 34.6° N ≈ 91.6 m


def test_nearest_picks_closest_of_each_kind():
    found = osm.nearest(LAT, LON, fixture_json("overpass_near.json")["elements"])
    road_m, road_name = found["road"]
    water_m, water_name = found["water"]
    assert road_name == "East Volcano Drive"
    assert road_m < 10
    assert water_name == "stream"
    assert 450 < water_m < 470


@respx.mock
async def test_nearby_from_overpass_and_geonames(client, settings):
    route = respx.post(settings.overpass_url).respond(json=fixture_json("overpass_near.json"))
    result = await osm.fetch(client, LAT, LON, settings)
    assert not isinstance(result, Uncacheable)
    v = result.value
    assert v.road_name == "East Volcano Drive"
    assert v.road_km == 0.0
    assert v.water_km == 0.46
    assert v.town == "Prescott Valley, AZ"
    assert v.town_population == 42197
    assert v.town_km == 1.23
    assert route.call_count == 1  # both found nearby: no widening query
    assert "ODbL" in result.note


@respx.mock
async def test_nearby_widens_search_for_whats_missing(client, settings):
    route = respx.post(settings.overpass_url)
    route.side_effect = [
        respx.MockResponse(json={"elements": []}),
        respx.MockResponse(json=fixture_json("overpass_near.json")),
    ]
    result = await osm.fetch(client, LAT, LON, settings)
    assert route.call_count == 2
    second_query = route.calls[1].request.content.decode()
    assert "highway" in second_query and "waterway" in second_query
    assert result.value.road_name == "East Volcano Drive"


@respx.mock
async def test_overpass_outage_still_shows_town_but_isnt_cached(client, settings):
    respx.post(settings.overpass_url).respond(504, content=fixture_bytes("overpass_504.html"))
    result = await osm.fetch(client, LAT, LON, settings)
    assert isinstance(result, Uncacheable)
    assert result.result.value.town == "Prescott Valley, AZ"
    assert result.result.value.road_km is None
    assert "Reload to retry" in result.result.note


@respx.mock
async def test_overpass_failure_backs_off_instead_of_hammering(client, settings):
    route = respx.post(settings.overpass_url).respond(429, text="rate limited")
    await osm.fetch(client, LAT, LON, settings)
    second = await osm.fetch(client, LAT, LON, settings)
    assert route.call_count == 1
    assert "busy a moment ago" in second.result.note
    assert second.result.value.town == "Prescott Valley, AZ"


def test_geonames_convert_skips_neighbourhoods():
    row = "\t".join
    raw = "\n".join(
        [
            row(["1", "Prescott", "Prescott", "", "34.54", "-112.47", "P", "PPLA2", "US", "", "AZ",
                 "", "", "", "45827", "", "", "", ""]),
            row(["2", "Downtown", "Downtown", "", "34.54", "-112.46", "P", "PPLX", "US", "", "AZ",
                 "", "", "", "5000", "", "", "", ""]),
            row(["3", "Hay-on-Wye", "Hay", "", "52.07", "-3.12", "P", "PPL", "GB", "", "WLS",
                 "", "", "", "1500", "", "", "", ""]),
        ]
    )  # fmt: skip
    out = towns.convert(raw).splitlines()
    assert out == ["Prescott, AZ\t34.54\t-112.47\t45827", "Hay-on-Wye, GB\t52.07\t-3.12\t1500"]


async def test_places_loads_from_data_dir(client, settings):
    places = await towns.get_places(client, settings.data_dir)
    name, km, pop = towns.nearest_town(places, 33.45, -112.07)
    assert name == "Phoenix, AZ"
    assert km < 1
    assert pop == 1608139
