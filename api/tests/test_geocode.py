"""Place search: typed coordinates stay local; names go to Nominatim politely and are cached."""

import time

import httpx
import pytest
import respx
from fastapi.testclient import TestClient

from app import geocode as g
from app.cache import ResponseCache
from app.main import create_app
from tests.conftest import fixture_json


@pytest.mark.parametrize(
    ("q", "expected"),
    [
        ("34.59, -112.42", (34.59, -112.42)),
        ("34.59 -112.42", (34.59, -112.42)),
        ("34.59N 112.42W", (34.59, -112.42)),
        ("33.9° S, 18.4° E", (-33.9, 18.4)),
        ("  45 ; -111  ", (45.0, -111.0)),
    ],
)
def test_coordinates_are_read_locally(q, expected):
    assert g.parse_coordinates(q) == expected


@pytest.mark.parametrize("q", ["Prescott AZ", "95.0, 10", "10, 200", "Route 66", "12"])
def test_non_coordinates_are_not(q):
    assert g.parse_coordinates(q) is None


@pytest.fixture
def cache(tmp_path):
    c = ResponseCache(tmp_path / "cache.sqlite")
    yield c
    c.close()


@pytest.fixture(autouse=True)
def no_wait(monkeypatch):
    monkeypatch.setattr(g, "MIN_INTERVAL_S", 0)


@respx.mock
async def test_coordinates_never_leave_the_machine(client, cache):
    route = respx.get(g.NOMINATIM).respond(json=[])
    result = await g.geocode(client, cache, "34.59050, -112.42350")
    assert route.call_count == 0
    assert result.places[0].lat == pytest.approx(34.5905) and result.source == "Typed coordinates"


@respx.mock
async def test_place_names_go_to_nominatim_with_a_user_agent_then_cache(client, cache):
    route = respx.get(g.NOMINATIM).respond(json=fixture_json("nominatim_prescott.json"))
    first = await g.geocode(client, cache, "Prescott   AZ")
    second = await g.geocode(client, cache, "prescott az")
    assert route.call_count == 1  # the second comes from the cache
    req = route.calls[0].request
    assert "Havenland" in req.headers["user-agent"]
    assert req.url.params["q"] == "Prescott AZ" and req.url.params["countrycodes"] == "us"
    p = first.places[0]
    assert p.name == "Prescott" and p.label.startswith("Prescott, Yavapai County, Arizona")
    assert p.bbox[0] < p.lon < p.bbox[2] and p.bbox[1] < p.lat < p.bbox[3]
    assert first == second and "OpenStreetMap" in first.attribution


@respx.mock
async def test_errors_are_reported_and_not_cached(client, cache):
    respx.get(g.NOMINATIM).respond(503)
    with pytest.raises(g.GeocodeError, match="503"):
        await g.geocode(client, cache, "Prescott AZ")
    respx.get(g.NOMINATIM).respond(json=fixture_json("nominatim_prescott.json"))
    assert (await g.geocode(client, cache, "Prescott AZ")).places


@respx.mock
async def test_requests_are_spaced_out(client, cache, monkeypatch):
    monkeypatch.setattr(g, "MIN_INTERVAL_S", 0.3)
    respx.get(g.NOMINATIM).respond(json=[])
    start = time.monotonic()
    await g.geocode(client, cache, "first place")
    await g.geocode(client, cache, "second place")
    assert time.monotonic() - start >= 0.3


def test_endpoint(settings):
    with respx.mock(assert_all_called=False) as router:
        router.get(g.NOMINATIM).mock(side_effect=httpx.ConnectError("down"))
        with TestClient(create_app(settings)) as c:
            assert (
                c.get("/geocode", params={"q": "45.68, -111.04"}).json()["places"][0]["lat"]
                == 45.68
            )
            assert c.get("/geocode", params={"q": "Bozeman"}).status_code == 502
            assert c.get("/geocode", params={"q": "x"}).status_code == 422


@respx.mock
async def test_a_rural_street_address_falls_back_to_the_census_geocoder(client, cache):
    respx.get(g.NOMINATIM).respond(json=[])  # OpenStreetMap has no house number out there
    respx.get(g.ADDRESS_POINTS[0].url).respond(json={"features": []})  # nor the county, then
    census = respx.get(g.CENSUS).respond(json=fixture_json("census_geocode_oakview.json"))
    result = await g.geocode(client, cache, "3655 Oak View Lane, Prescott, AZ")
    assert result.source == g.CENSUS_SOURCE
    place = result.places[0]
    assert place.label == "3655 OAK VIEW LN, PRESCOTT, AZ, 86305"
    assert (round(place.lat, 4), round(place.lon, 4)) == (34.6827, -112.5303)
    assert "interpolated" in result.attribution
    assert census.calls[0].request.url.params["benchmark"] == "Public_AR_Current"
    # Cached like any answer.
    await g.geocode(client, cache, "3655 Oak View Lane, Prescott, AZ")
    assert census.call_count == 1


@respx.mock
async def test_place_names_never_go_to_the_census_geocoder(client, cache):
    respx.get(g.NOMINATIM).respond(json=[])
    census = respx.get(g.CENSUS).respond(json={})
    result = await g.geocode(client, cache, "Nowhere Junction")
    assert result.places == [] and census.call_count == 0


@respx.mock
async def test_a_census_failure_leaves_the_empty_answer(client, cache):
    respx.get(g.NOMINATIM).respond(json=[])
    respx.get(g.ADDRESS_POINTS[1].url).respond(status_code=503)
    respx.get(g.CENSUS).mock(side_effect=httpx.ConnectError("down"))
    result = await g.geocode(client, cache, "12 Main St, Nowhere, MT")
    assert result.places == [] and result.source == g.SOURCE
    # Not cached: once the Census geocoder is back, the same search places it.
    respx.get(g.CENSUS).respond(json=fixture_json("census_geocode_oakview.json"))
    again = await g.geocode(client, cache, "12 Main St, Nowhere, MT")
    assert again.source == g.CENSUS_SOURCE and again.places


YAVAPAI, MONTANA, ARKANSAS = g.ADDRESS_POINTS[:3]


@respx.mock
async def test_a_yavapai_address_comes_from_county_points(client, cache):
    respx.get(g.NOMINATIM).respond(json=[])
    census = respx.get(g.CENSUS).respond(json={})
    county = respx.get(YAVAPAI.url).respond(json=fixture_json("yavapai_address_pheasant.json"))
    result = await g.geocode(client, cache, "13655 N Pheasant Run, Prescott, AZ")
    assert result.source == YAVAPAI.name and census.call_count == 0
    assert result.places[0].match == "exact"
    place = result.places[0]
    assert "13655 N PHEASANT RUN RD" in place.label and "parcel 300-28-092C" in place.label
    assert (round(place.lat, 4), round(place.lon, 4)) == (34.7428, -112.6083)
    params = county.calls[0].request.url.params
    assert params["where"] == "ADD_NUMBER=13655 AND UPPER(LST_NAME) LIKE 'PHEASANT RUN%'"
    assert params["outSR"] == "4326"


@respx.mock
async def test_state_address_points_beat_the_interpolated_census_point(client, cache):
    # 1321 Webber Rd, Mountain Home AR: the state's point is the house, ~550 m from where
    # the street-range geocoders put it. Nominatim isn't asked at all.
    osm = respx.get(g.NOMINATIM).respond(json=[])
    respx.get(ARKANSAS.url).respond(json=fixture_json("arkansas_address_webber.json"))
    result = await g.geocode(client, cache, "1321 Webber Road, Mountain Home, AR")
    assert result.source == ARKANSAS.name
    assert result.places[0].label == "1321 Webber Rd, Mountain Home, AR"
    assert round(result.places[0].lon, 4) == -92.4184 and osm.call_count == 0

    respx.get(MONTANA.url).respond(json=fixture_json("montana_address_oldcoach.json"))
    result = await g.geocode(client, cache, "12598 Old Coach, Three Forks, MT")
    assert result.source == MONTANA.name
    assert result.places[0].label == (
        "12598 Old Coach Road, Three Forks, MT (parcel 06120906101010000)"
    )


@respx.mock
async def test_a_point_in_another_town_is_not_the_address(client, cache):
    respx.get(g.NOMINATIM).respond(json=[])
    respx.get(YAVAPAI.url).respond(json=fixture_json("yavapai_address_pheasant.json"))
    census = respx.get(g.CENSUS).respond(json=fixture_json("census_geocode_oakview.json"))
    result = await g.geocode(client, cache, "13655 N Pheasant Run, Phoenix, AZ")
    assert result.source == g.CENSUS_SOURCE and census.call_count == 1


def test_street_parts_keep_only_the_name():
    assert g.street_parts("13655 N Pheasant Run, Prescott, AZ") == (13655, "PHEASANT RUN")
    assert g.street_parts("3655 W Oak View Ln") == (3655, "OAK VIEW")
    assert g.street_parts("Pheasant Run, Prescott") is None
    # Anything that isn't a letter, digit or apostrophe never reaches the county's query.
    number, name = g.street_parts("5 O'Neil Rd; DROP TABLE x, AZ")
    assert ";" not in name and number == 5


ADDRESS_SAMPLES = {
    # state: (search, expected first label, rounded lat, rounded lon)
    "CO": ("32 Paddock Ln, Florissant, CO", "32 PADDOCK LN, FLORISSANT, CO", 38.8845, -105.4034),
    "UT": ("102 Thorn Creek Dr, Kamas, UT", "102 THORN CREEK DR, KAMAS, UT", 40.6537, -111.28),
    "NC": (
        "10 Academy St, Marshall, NC",
        "10 ACADEMY STREET, MARSHALL NC, 28753",
        35.8485,
        -82.7371,
    ),
    "VT": (
        "61 Repa Rd, Underhill, VT",
        "61 REPA RD, UNDERHILL, VT (parcel 660-209-10781)",
        44.5643,
        -72.9509,
    ),
}


@pytest.mark.parametrize("state", ADDRESS_SAMPLES)
@respx.mock
async def test_each_state_reads_its_address_points(client, cache, state):
    q, label, lat, lon = ADDRESS_SAMPLES[state]
    [svc] = [s for s in g.ADDRESS_POINTS if s.state.search(q)]
    osm = respx.get(g.NOMINATIM).respond(json=[])
    route = respx.get(svc.url).respond(json=fixture_json(f"address_{state.lower()}_sample.json"))
    result = await g.geocode(client, cache, q)
    assert result.source == svc.name and osm.call_count == 0
    place = result.places[0]
    assert place.label == label and (round(place.lat, 4), round(place.lon, 4)) == (lat, lon)
    where = route.calls[0].request.url.params["where"]
    if state == "NC":  # four "10 Academy St"s across the state: only Marshall's is kept
        assert len(result.places) == 1
    # Text house numbers are quoted; numeric ones aren't.
    assert ("='" in where) == svc.text_number


@respx.mock
async def test_a_broken_address_service_falls_through_to_the_next_geocoder(client, cache):
    respx.get(MONTANA.url).respond(text="<html>maintenance</html>")
    respx.get(g.NOMINATIM).respond(json=[])
    census = respx.get(g.CENSUS).respond(json=fixture_json("census_geocode_oakview.json"))
    result = await g.geocode(client, cache, "12598 Old Coach, Three Forks, MT")
    assert result.source == g.CENSUS_SOURCE and census.call_count == 1


@respx.mock
async def test_malformed_address_points_are_skipped(client, cache):
    feats = [{"attributes": {"Add_Number": 1}}, {"attributes": None, "geometry": {"x": "?"}}]
    respx.get(MONTANA.url).respond(json={"features": feats})
    assert await g.address_point(client, MONTANA, "1 Main St, Bozeman, MT") is None


def test_quotes_in_a_street_name_are_escaped_for_the_where_clause():
    number, name = g.street_parts("12 O'Brien Rd, Bozeman, MT")
    assert name == "O'BRIEN" and name.replace("'", "''") == "O''BRIEN"


@pytest.mark.parametrize(
    ("q", "expected"),
    [
        ("112.42 W, 34.59 N", (34.59, -112.42)),  # longitude first, with letters
        ("-34.5N 112.4W", (34.5, -112.4)),  # the letter decides the sign
        ("34.5 S, 20 E", (-34.5, 20.0)),
        ("10 N 20 N", None),  # two latitudes
    ],
)
def test_lettered_coordinates_in_either_order(q, expected):
    assert g.parse_coordinates(q) == expected


def test_a_street_address_result_says_whether_it_is_the_address():
    place = g.Place(name="x", label="Old Highway 50, Centerville, TN", lat=35.8, lon=-87.4)
    assert g.mark_match(place, "1800 Old Hwy 100, Centerville, TN").match == "approximate"
    exact = g.Place(name="x", label="1800, Old Highway 100, Centerville, TN", lat=1, lon=2)
    assert g.mark_match(exact, "1800 Old Hwy 100, Centerville, TN").match == "exact"
    town = g.Place(name="Prescott", label="Prescott, Yavapai County, Arizona", lat=1, lon=2)
    assert g.mark_match(town, "3655 Oak View Ln, Prescott, AZ").match == "approximate"


@respx.mock
async def test_nominatim_street_results_are_marked(client, cache):
    respx.get(g.NOMINATIM).respond(
        json=[
            {
                "display_name": "Old Highway 50, Centerville, Hickman County, Tennessee",
                "lat": "35.8",
                "lon": "-87.4",
                "addresstype": "road",
            }
        ]
    )
    result = await g.geocode(client, cache, "1800 Old Hwy 100, Centerville, TN")
    assert result.places[0].match == "approximate"
    other = await g.geocode(client, cache, "Prescott AZ")
    assert all(p.match is None for p in other.places)


@respx.mock
async def test_a_place_abroad_is_found_worldwide_when_the_us_has_none(client, cache):
    sarlat = [
        {
            "name": "Sarlat-la-Canéda",
            "display_name": "Sarlat-la-Canéda, Dordogne, Nouvelle-Aquitaine, France",
            "lat": "44.8897",
            "lon": "1.2166",
            "addresstype": "town",
        }
    ]
    route = respx.get(g.NOMINATIM).mock(
        side_effect=lambda req: httpx.Response(
            200, json=[] if req.url.params.get("countrycodes") == "us" else sarlat
        )
    )
    result = await g.geocode(client, cache, "Sarlat, Dordogne, France")
    assert [c.request.url.params.get("countrycodes") for c in route.calls] == ["us", None]
    assert result.places[0].label.endswith("France")
    # One country, or everywhere, is never asked twice.
    route.reset()
    await g.geocode(client, cache, "Sarlat", "fr")
    assert route.call_count == 1


def test_the_endpoint_searches_everywhere_on_request(settings):
    with respx.mock() as router:
        route = router.get(g.NOMINATIM).respond(json=[])
        with TestClient(create_app(settings)) as c:
            assert c.get("/geocode", params={"q": "Sarlat", "country": "all"}).status_code == 200
            assert c.get("/geocode", params={"q": "Sarlat", "country": "usa"}).status_code == 422
    assert "countrycodes" not in route.calls[0].request.url.params
