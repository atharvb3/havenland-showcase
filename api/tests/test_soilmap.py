"""Soil map: the WKT parser and box maths, and the SDA queries with recorded responses."""

import httpx
import pytest
import respx
from fastapi.testclient import TestClient

from app import soilmap
from app.adapters import ssurgo
from app.adapters.base import AdapterError
from app.main import create_app
from tests.conftest import LAT, LON, fixture_json

# The parcel the fixtures were recorded with: about 460 x 330 m, mostly Lonti.
RING = [(-112.3125, 34.6185), (-112.3075, 34.6185), (-112.3075, 34.6215), (-112.3125, 34.6215)]


def test_wkt_polygon_multipolygon_and_collection():
    poly = soilmap.wkt_polygons("POLYGON ((0 0, 1 0, 1 1, 0 0))")
    assert poly == [[[[0, 0], [1, 0], [1, 1], [0, 0]]]]

    multi = soilmap.wkt_polygons(
        "MULTIPOLYGON (((0 0, 4 0, 4 4, 0 0), (1 1, 2 1, 2 2, 1 1)), ((5 5, 6 5, 6 6, 5 5)))"
    )
    assert len(multi) == 2 and len(multi[0]) == 2  # the first keeps its hole
    assert multi[1][0][1] == [6, 5]

    # An intersection along the box edge can leave a line; only the polygon is kept.
    mixed = soilmap.wkt_polygons(
        "GEOMETRYCOLLECTION (POLYGON ((0 0, 1 0, 1 1, 0 0)), LINESTRING (1 1, 2 2))"
    )
    assert len(mixed) == 1
    assert soilmap.wkt_polygons("POLYGON EMPTY") == []
    assert soilmap.wkt_polygons("POLYGON ((-112.3 34.6, -112.2 34.6, -112.2 34.7, -112.3 34.6))")[
        0
    ][0][0] == [-112.3, 34.6]
    with pytest.raises(ValueError):
        soilmap.wkt_polygons("POLYGON ((0 0, 1 0, 1 1, 0 0)")


def test_box_covers_the_site_and_the_parcel():
    w, s, e, n = soilmap.box_around(LAT, LON, None)
    assert (n - s) * soilmap.M_PER_DEG == pytest.approx(1200, abs=1)
    assert w < LON < e and s < LAT < n
    # A parcel off to the east grows the box to hold it plus the margin.
    east = [(LON + 0.01, LAT), (LON + 0.012, LAT), (LON + 0.012, LAT + 0.001)]
    w2, _, e2, _ = soilmap.box_around(LAT, LON, east)
    assert w2 == w and e2 > LON + 0.012
    with pytest.raises(AdapterError, match="too large"):
        soilmap.box_around(LAT, LON, [(LON, LAT), (LON + 0.1, LAT), (LON, LAT + 0.1)])


def test_planar_area_is_square_degrees():
    assert soilmap.planar_area([(0, 0), (2, 0), (2, 3), (0, 3)]) == 6


def recorded():
    """The two SDA answers in order: polygons, then the map units' ratings."""
    return respx.post(ssurgo.URL).mock(
        side_effect=[
            httpx.Response(200, json=fixture_json("sda_soilmap_polygons.json")),
            httpx.Response(200, json=fixture_json("sda_soilmap_units.json")),
        ]
    )


@respx.mock
async def test_soil_map_from_recorded_answers(client, tmp_path):
    route = recorded()
    m = await soilmap.soil_map(client, tmp_path, LAT, LON, RING)

    assert [u.symbol for u in m.units] == ["LoD", "Wn", "SuB"]  # largest share of the parcel first
    lonti = m.units[0]
    assert lonti.component == "Lonti" and lonti.pct_of_map_unit == 60
    assert lonti.ratings["septic"].rating == "Very limited"
    assert lonti.ratings["septic"].reasons == ["Slow water movement", "Slope"]
    assert lonti.ratings["dwelling"].reasons[0] == "Shrink-swell"
    wineg = m.units[1]
    assert (
        wineg.ratings["dwelling"].rating == "Not limited"
        and wineg.ratings["dwelling"].reasons == []
    )
    assert wineg.farmland_class == "Prime farmland if irrigated"
    # These older surveys number their layers (H1, H2...): topsoil is the first layer.
    assert (lonti.topsoil_cm, lonti.topsoil_basis) == (13, "surface layer")
    assert wineg.topsoil_cm == 5

    # Shares come from SDA's own clipped areas over the parcel's area.
    assert lonti.parcel_pct == pytest.approx(85.8, abs=0.1)
    assert wineg.parcel_pct == pytest.approx(14.2, abs=0.1)
    assert m.parcel_unmapped_pct == pytest.approx(0, abs=0.2)

    features = m.features["features"]
    assert {f["properties"]["mukey"] for f in features} == {u.mukey for u in m.units}
    assert all(f["geometry"]["type"] in ("Polygon", "MultiPolygon") for f in features)

    first, second = (c.request.content.decode() for c in route.calls)
    assert "STIntersection" in first and "MakeValid" in first and "-112.3125000" in first
    assert "'52875'" in second and "ENG - Septic Tank Absorption Fields" in second

    # Cached on disk: the same box and parcel make no new requests.
    again = await soilmap.soil_map(client, tmp_path, LAT, LON, RING)
    assert again == m and route.call_count == 2


@respx.mock
async def test_soil_map_without_a_parcel_has_no_shares(client, tmp_path):
    recorded()
    m = await soilmap.soil_map(client, tmp_path, LAT, LON)
    assert all(u.parcel_pct is None for u in m.units)
    assert m.parcel_unmapped_pct is None


@respx.mock
async def test_unsurveyed_land_is_said_so(client, tmp_path):
    route = respx.post(ssurgo.URL).respond(json={})
    m = await soilmap.soil_map(client, tmp_path, LAT, LON)
    assert m.units == [] and m.features["features"] == []
    assert "No SSURGO soil survey" in (m.note or "")
    assert route.call_count == 1  # no ratings query for no map units


@respx.mock
async def test_mukeys_that_are_not_digits_never_reach_the_sql(client, tmp_path):
    polys = fixture_json("sda_soilmap_polygons.json")
    polys["Table"][1][0] = "1'); DROP TABLE mapunit; --"
    route = respx.post(ssurgo.URL).mock(
        side_effect=[
            httpx.Response(200, json=polys),
            httpx.Response(200, json=fixture_json("sda_soilmap_units.json")),
        ]
    )
    m = await soilmap.soil_map(client, tmp_path, LAT, LON)
    assert "DROP" not in route.calls[1].request.content.decode()
    assert all(u.mukey.isdigit() for u in m.units)


@pytest.fixture
def api(settings):
    with TestClient(create_app(settings)) as c:
        yield c


@respx.mock
def test_site_soil_map_endpoint(api):
    recorded()
    site = api.post("/sites", json={"name": "Lot", "lat": LAT, "lon": LON}).json()
    api.patch(f"/sites/{site['id']}", json={"boundary": RING})
    res = api.get(f"/sites/{site['id']}/soils/map")
    assert res.status_code == 200
    body = res.json()
    assert body["units"][0]["parcel_pct"] == pytest.approx(85.8, abs=0.1)
    assert "SSURGO" in body["source"] and body["retrieved_at"]


@respx.mock
def test_soil_map_maintenance_window_is_a_502(api):
    respx.post(ssurgo.URL).respond(text="Soil Data Access is down for daily maintenance")
    res = api.get("/soils/map", params={"lat": LAT, "lon": LON})
    assert res.status_code == 502 and "maintenance" in res.json()["detail"]


@respx.mock
async def test_named_a_horizons_give_the_topsoil_depth(client, tmp_path):
    units = fixture_json("sda_soilmap_units.json")
    cols = units["Table"][0]
    for row in units["Table"][1:]:
        if row[0] == "52875":
            row[cols.index("topsoil_cm")] = "20"
    respx.post(ssurgo.URL).mock(
        side_effect=[
            httpx.Response(200, json=fixture_json("sda_soilmap_polygons.json")),
            httpx.Response(200, json=units),
        ]
    )
    m = await soilmap.soil_map(client, tmp_path, LAT, LON, RING)
    lonti = next(u for u in m.units if u.mukey == "52875")
    assert (lonti.topsoil_cm, lonti.topsoil_basis) == (20, "horizons")
