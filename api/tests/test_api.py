"""The HTTP API end to end, with every upstream data source mocked by recorded responses."""

import json
import re

import httpx
import pytest
import respx
from fastapi.testclient import TestClient

from app import zoning
from app.adapters import (
    groundwater,
    hazards,
    loadprofile,
    noaa_normals,
    openmeteo,
    opentopo,
    radon,
    seismic,
    ssurgo,
    usgs,
    wind,
)
from app.land import LandError
from app.main import create_app
from tests.conftest import LAT, LON, fixture_json

PVWATTS_URL = "https://developer.nlr.gov/api/pvwatts/v8.json"
FIELDS = [
    "elevation_m",
    "slope",
    "soil",
    "solar_10kw",
    "climate_10yr",
    "nearby",
    "hazards",
    "groundwater",
    "growing",
    "future",
    "wind",
    "seismic",
    "radon",
]


def cmra_recorded(request):
    """The recorded CMRA answer for whichever service and scenario was asked."""
    m = re.search(r"LOCA2_Ensemble_(SSP\d+)_(\w+?)_1950_2100", str(request.url))
    return httpx.Response(200, json=fixture_json("cmra_upper_verde.json")[f"{m[2]}|{m[1]}"])


@pytest.fixture
def upstream(settings):
    with respx.mock(assert_all_called=False) as router:
        router.get(radon.URL, name="radon").respond(
            json=fixture_json("epa_radon_zones_sample.json")
        )
        router.get(loadprofile.COUNTIES, name="census").respond(
            json=fixture_json("census_county_yavapai.json")
        )
        # TIGERweb's county for zoning (the brief's zoning fact): no answer, so zoning is unknown.
        router.get(zoning.COUNTIES, name="tigerweb").respond(json={"features": []})
        router.get(seismic.URL, name="seismic").respond(
            json=fixture_json("usgs_seismic_asce722.json")
        )
        router.get(noaa_normals.SEARCH, params={"dataset": wind.HOURLY}).respond(
            json=fixture_json("noaa_wind_search.json")
        )
        router.get(noaa_normals.DATA, params={"dataset": wind.HOURLY}).respond(
            json=fixture_json("noaa_wind_hourly.json")
        )
        router.get(usgs.URL, name="usgs").respond(json=fixture_json("usgs_epqs.json"))
        # The terrain tiles (the first elevation fallback) are down here: the 90 m one answers.
        router.get(url__regex=r"elevation-tiles-prod/terrarium/").respond(503)
        router.post(ssurgo.URL, name="ssurgo").respond(json=fixture_json("ssurgo_sda.json"))
        router.get(PVWATTS_URL, name="pvwatts").respond(json=fixture_json("pvwatts_v8.json"))
        router.get(openmeteo.URL, name="climate").respond(
            json=fixture_json("openmeteo_archive.json")
        )
        router.get(opentopo.OM_ELEVATION, name="elevation_grid").respond(
            json=fixture_json("openmeteo_elevation_grid.json")
        )
        router.post(settings.overpass_url, name="overpass").respond(
            json=fixture_json("overpass_near.json")
        )
        router.get(hazards.NFHL, name="fema").respond(json=fixture_json("fema_nfhl_x.json"))
        router.get(url__regex=r"imagery\.geoplatform\.gov/", name="wildfire").respond(
            json=fixture_json("wrc_whp.json")
        )
        router.get(groundwater.LEVELS, name="gw_levels").respond(
            json=fixture_json("usgs_gw_levels.json")
        )
        router.get(groundwater.WELLS, name="gw_wells").respond(
            json=fixture_json("usgs_gw_wells.json")
        )
        router.get(noaa_normals.SEARCH, name="noaa_search").respond(
            json=fixture_json("noaa_normals_search.json")
        )
        router.get(noaa_normals.DATA, params={"dataset": noaa_normals.NORMALS}).respond(
            json=fixture_json("noaa_normals_frost.json")
        )
        router.get(url__regex=r"services3\.arcgis\.com/.*LOCA2_Ensemble_", name="cmra").mock(
            side_effect=cmra_recorded
        )
        router.get(noaa_normals.DATA, params={"dataset": noaa_normals.MONTHLY}).respond(
            json=fixture_json("noaa_normals_monthly.json")
        )
        router.get(noaa_normals.DATA, name="noaa_years").respond(
            json=fixture_json("noaa_gsoy_emnt.json")
        )
        yield router


@pytest.fixture
def api(settings):
    with TestClient(create_app(settings)) as c:
        yield c


def test_point_data_has_every_field_sourced(api, upstream):
    res = api.get("/data", params={"lat": LAT, "lon": LON})
    assert res.status_code == 200
    data = res.json()
    assert data["site_id"] is None
    for field in FIELDS:
        assert data[field]["value"] is not None, field
        assert data[field]["source"], field
        assert data[field]["retrieved_at"], field
    assert data["elevation_m"]["value"] == 1517.2
    assert data["nearby"]["value"]["town"] == "Prescott Valley, AZ"
    assert len(data["growing"]["value"]["monthly"]) == 12


def test_second_call_is_served_from_cache(api, upstream):
    api.get("/data", params={"lat": LAT, "lon": LON})
    calls_before = len(upstream.calls)
    res = api.get("/data", params={"lat": LAT, "lon": LON})
    assert res.status_code == 200
    assert len(upstream.calls) == calls_before


def test_failures_show_a_reason_and_are_retried(api, upstream):
    upstream["ssurgo"].respond(503, text="down for maintenance")
    first = api.get("/data/soil", params={"lat": LAT, "lon": LON}).json()
    assert first["value"] is None
    assert "Unavailable right now" in first["note"]

    upstream["ssurgo"].respond(json=fixture_json("ssurgo_sda.json"))
    second = api.get("/data/soil", params={"lat": LAT, "lon": LON}).json()
    assert second["value"][0]["component"] == "Lonti"


def test_partial_fallbacks_are_not_cached(api, upstream):
    upstream["usgs"].respond(503)
    first = api.get("/data/elevation_m", params={"lat": LAT, "lon": LON}).json()
    # The elevation-grid mock answers first: its first recorded value.
    assert first["value"] == 1508.0 and "Copernicus" in first["source"]

    upstream["usgs"].respond(json=fixture_json("usgs_epqs.json"))
    second = api.get("/data/elevation_m", params={"lat": LAT, "lon": LON}).json()
    assert second["value"] == 1517.2 and second["source"].startswith("USGS")


def test_a_crashing_adapter_never_breaks_the_card(api, upstream, monkeypatch):
    async def boom(*_args, **_kwargs):
        raise RuntimeError("bug")

    monkeypatch.setattr(usgs, "fetch", boom)
    res = api.get("/data", params={"lat": LAT, "lon": LON})
    assert res.status_code == 200
    assert res.json()["elevation_m"]["value"] is None
    assert res.json()["soil"]["value"] is not None


def test_refresh_bypasses_cache(api, upstream):
    api.get("/data/soil", params={"lat": LAT, "lon": LON})
    api.get("/data/soil", params={"lat": LAT, "lon": LON, "refresh": True})
    assert upstream["ssurgo"].call_count == 2


def test_rejects_bad_coordinates_and_fields(api):
    assert api.get("/data", params={"lat": 95, "lon": 0}).status_code == 422
    assert api.get("/data/zoning", params={"lat": LAT, "lon": LON}).status_code == 422


def test_site_lifecycle(api, upstream):
    created = api.post("/sites", json={"name": "Prescott test", "lat": LAT, "lon": LON})
    assert created.status_code == 201
    site = created.json()
    assert site["id"] and site["created_at"]

    assert [s["id"] for s in api.get("/sites").json()] == [site["id"]]
    data = api.get(f"/sites/{site['id']}/data").json()
    assert data["site_id"] == site["id"]
    assert data["soil"]["value"][0]["component"] == "Lonti"
    assert api.get(f"/sites/{site['id']}/data/solar_10kw").json()["value"]["annual_kwh"] > 0

    patched = api.patch(
        f"/sites/{site['id']}", json={"splat_url": "/files/splats/prescott.spz"}
    ).json()
    assert patched["splat_url"] == "/files/splats/prescott.spz"
    assert patched["name"] == "Prescott test"

    assert api.delete(f"/sites/{site['id']}").status_code == 204
    assert api.get(f"/sites/{site['id']}").status_code == 404


def test_sites_survive_a_restart(settings, upstream):
    with TestClient(create_app(settings)) as first:
        site_id = first.post("/sites", json={"name": "Keep me", "lat": LAT, "lon": LON}).json()[
            "id"
        ]
    with TestClient(create_app(settings)) as second:
        assert second.get(f"/sites/{site_id}").json()["name"] == "Keep me"


def test_concurrent_site_reads_never_miss(api, upstream):
    from concurrent.futures import ThreadPoolExecutor

    site_id = api.post("/sites", json={"name": "Busy", "lat": LAT, "lon": LON}).json()["id"]
    api.get(f"/sites/{site_id}/data")  # warm the cache so the test is about the store
    with ThreadPoolExecutor(max_workers=12) as pool:
        codes = list(
            pool.map(lambda f: api.get(f"/sites/{site_id}/data/{f}").status_code, FIELDS * 10)
        )
    assert set(codes) == {200}


def test_layout_round_trip(api, upstream):
    site_id = api.post("/sites", json={"name": "Layout", "lat": LAT, "lon": LON}).json()["id"]
    empty = api.get(f"/sites/{site_id}/layout").json()
    assert empty["blocks"] == [] and empty["scene"]["flip"] is True

    layout = {
        "blocks": [
            {"id": "a", "type": "cabin", "position": [1.5, 0.2, -3], "rotation_y": 0.5, "scale": 1},
            {"id": "b", "type": "solar_row", "position": [4, 0.2, 2], "rotation_y": 0, "scale": 1.2,
             "kw": 4},
        ],
        "scene": {"flip": False, "ground_y": 0.2, "units_per_m": 0.5},
    }  # fmt: skip
    saved = api.put(f"/sites/{site_id}/layout", json=layout).json()
    assert saved["updated_at"]
    again = api.get(f"/sites/{site_id}/layout").json()
    assert again["blocks"] == saved["blocks"]
    assert again["blocks"][1]["kw"] == 4
    assert again["scene"] == layout["scene"]


def test_land_edits_round_trip_in_order(api, upstream):
    sid = api.post("/sites", json={"name": "Edits", "lat": LAT, "lon": LON}).json()["id"]
    rect = {"kind": "rect", "x": 10, "z": -5, "w": 14, "d": 10, "rot": 0.3}
    pond = {"kind": "ellipse", "x": -30, "z": 20, "w": 18, "d": 12, "rot": 0}
    edits = [
        {"id": "pad", "type": "level", "name": "House pad", "shape": rect, "y": 1.25,
         "batter": 2},
        {"id": "pond", "type": "dig", "shape": pond, "bottom_y": -2, "side": 3, "water_y": -0.4},
        {"id": "berm", "type": "raise", "shape": rect, "height": 1.2, "side": 2},
        {"id": "trees", "type": "clear", "shape": pond},
        {"id": "orchard", "type": "plant", "shape": rect, "kind": "fruit", "spacing": 6,
         "height": 4},
    ]  # fmt: skip
    body = {"blocks": [], "land_edits": edits}
    api.put(f"/sites/{sid}/layout", params={"frame": "land"}, json=body)
    again = api.get(f"/sites/{sid}/layout", params={"frame": "land"}).json()
    assert [e["id"] for e in again["land_edits"]] == ["pad", "pond", "berm", "trees", "orchard"]
    assert again["land_edits"][0] == {**edits[0], "shape": rect}
    assert again["land_edits"][3]["name"] is None
    # Older layouts, saved before land edits, read back with none.
    api.put(f"/sites/{sid}/layout", json={"blocks": []})
    assert api.get(f"/sites/{sid}/layout").json()["land_edits"] == []


def test_drives_surfaces_and_fences_round_trip(api, upstream):
    sid = api.post("/sites", json={"name": "Drive", "lat": LAT, "lon": LON}).json()["id"]
    line = {"kind": "path", "x": -40, "z": 30, "w": 3.6, "d": 3.6, "rot": 0,
            "points": [[0, 0], [25, -10], [40, -30]]}  # fmt: skip
    edits = [
        {"id": "drive", "type": "drive", "shape": line, "max_grade": 0.1, "batter": 2,
         "surface": "gravel", "depth": 0.15, "serves_lots": True},
        {"id": "lawn", "type": "surface", "name": None,
         "shape": {"kind": "rect", "x": 0, "z": 0, "w": 12, "d": 8, "rot": 0},
         "material": "lawn", "depth": 0.1},
        {"id": "fence", "type": "fence", "name": "Paddock", "shape": {**line, "w": 0.3, "d": 0.3},
         "kind": "deer", "height": 2.4, "post_spacing": 4},
        {"id": "oak", "type": "note", "text": "Big oak, keep\nRoots reach 15 m",
         "shape": {"kind": "ellipse", "x": 5, "z": 5, "w": 3, "d": 3, "rot": 0}},
    ]  # fmt: skip
    res = api.put(f"/sites/{sid}/layout", params={"frame": "land"}, json={"land_edits": edits})
    assert res.status_code == 200, res.text
    again = api.get(f"/sites/{sid}/layout", params={"frame": "land"}).json()["land_edits"]
    assert again[0]["shape"]["points"] == line["points"]
    assert again[0]["serves_lots"] is True
    assert "points" not in again[1]["shape"]  # rectangles carry none
    assert again[2]["kind"] == "deer"
    assert again[3]["text"] == "Big oak, keep\nRoots reach 15 m"
    for bad in (
        {**edits[0], "shape": {**line, "points": None}},  # a path needs its points
        {**edits[0], "max_grade": 0},
        {**edits[1], "material": "lava"},
        {**edits[2], "post_spacing": 0.1},
        {**edits[3], "text": "x" * 501},
    ):
        res = api.put(f"/sites/{sid}/layout", params={"frame": "land"}, json={"land_edits": [bad]})
        assert res.status_code == 422, bad


def test_swales_walls_and_ground_cover_round_trip(api, upstream):
    sid = api.post("/sites", json={"name": "Swale", "lat": LAT, "lon": LON}).json()["id"]
    line = {"kind": "path", "x": 0, "z": 0, "w": 1, "d": 1, "rot": 0, "points": [[0, 0], [30, 5]]}
    pad = {"kind": "rect", "x": 20, "z": 20, "w": 12, "d": 8, "rot": 0}
    edits = [
        {"id": "sw", "type": "swale", "shape": line, "depth": 0.4, "side": 3, "cover": "seed"},
        {"id": "pad", "type": "level", "shape": pad, "y": 1.2, "batter": 2, "walls": ["s", "e"]},
    ]
    res = api.put(f"/sites/{sid}/layout", params={"frame": "land"}, json={"land_edits": edits})
    assert res.status_code == 200, res.text
    again = api.get(f"/sites/{sid}/layout", params={"frame": "land"}).json()["land_edits"]
    assert again[0]["cover"] == "seed" and again[0]["depth"] == 0.4
    assert again[1]["walls"] == ["s", "e"] and "cover" not in again[1]
    for bad in (
        {**edits[0], "depth": 0},
        {**edits[1], "walls": ["up"]},
        {**edits[0], "cover": "x"},
    ):
        res = api.put(f"/sites/{sid}/layout", params={"frame": "land"}, json={"land_edits": [bad]})
        assert res.status_code == 422, bad


def test_phases_and_easements_round_trip(api, upstream):
    sid = api.post("/sites", json={"name": "Phases", "lat": LAT, "lon": LON}).json()["id"]
    line = {
        "kind": "path",
        "x": 0,
        "z": 0,
        "w": 6.1,
        "d": 6.1,
        "rot": 0,
        "points": [[0, 0], [80, 0]],
    }
    layout = {
        "blocks": [{"id": "h", "type": "house", "position": [0, 0, 0], "phase": 2},
                   {"id": "c", "type": "cabin", "position": [20, 0, 0]}],
        "land_edits": [{"id": "e", "type": "easement", "purpose": "access", "shape": line,
                        "phase": 1},
                       {"id": "k", "type": "deck", "y": 1.2,
                        "shape": {"kind": "rect", "x": 5, "z": 5, "w": 4.88, "d": 3.66, "rot": 0}},
                       {"id": "t", "type": "thin", "gap_m": 3.048,
                        "shape": {"kind": "ellipse", "x": 0, "z": 0, "w": 60, "d": 60, "rot": 0}}],
    }  # fmt: skip
    res = api.put(f"/sites/{sid}/layout", params={"frame": "land"}, json=layout)
    assert res.status_code == 200, res.text
    again = api.get(f"/sites/{sid}/layout", params={"frame": "land"}).json()
    assert again["blocks"][0]["phase"] == 2 and "phase" not in again["blocks"][1]
    assert again["land_edits"][0]["purpose"] == "access" and again["land_edits"][0]["phase"] == 1
    assert again["land_edits"][1]["y"] == 1.2
    assert again["land_edits"][2]["gap_m"] == 3.048
    bad = {**layout, "blocks": [{**layout["blocks"][0], "phase": 0}]}
    assert api.put(f"/sites/{sid}/layout", params={"frame": "land"}, json=bad).status_code == 422


def test_scan_removals_round_trip_and_are_checked(api, upstream):
    sid = api.post("/sites", json={"name": "Scan", "lat": LAT, "lon": LON}).json()["id"]
    box = {"id": "car", "name": "Old truck", "x": 1.5, "y": 0.4, "z": -2, "w": 2, "h": 1.2,
           "d": 4.5, "rot": 0.2, "floor": True}  # fmt: skip
    api.put(f"/sites/{sid}/layout", json={"blocks": [], "scan_removals": [box]})
    assert api.get(f"/sites/{sid}/layout").json()["scan_removals"] == [box]
    bad = {**box, "w": 0}
    assert api.put(f"/sites/{sid}/layout", json={"scan_removals": [bad]}).status_code == 422


def test_land_edits_are_checked(api, upstream):
    sid = api.post("/sites", json={"name": "Edits", "lat": LAT, "lon": LON}).json()["id"]
    shape = {"kind": "rect", "x": 0, "z": 0, "w": 10, "d": 10, "rot": 0}
    bad = [
        {"id": "a", "type": "dig", "shape": shape, "bottom_y": 0, "side": 3, "water_y": -1},
        {"id": "b", "type": "level", "shape": {**shape, "w": 0}, "y": 0, "batter": 2},
        {"id": "c", "type": "raise", "shape": shape, "height": 50, "side": 2},
        {"id": "d", "type": "terraform", "shape": shape},
        {"id": "e", "type": "level", "shape": {**shape, "kind": "blob"}, "y": 0, "batter": 2},
    ]
    for edit in bad:
        res = api.put(f"/sites/{sid}/layout", params={"frame": "land"}, json={"land_edits": [edit]})
        assert res.status_code == 422, edit


def test_layout_rejects_unknown_block_types(api, upstream):
    site_id = api.post("/sites", json={"name": "Layout", "lat": LAT, "lon": LON}).json()["id"]
    bad = {"blocks": [{"id": "x", "type": "castle", "position": [0, 0, 0]}]}
    assert api.put(f"/sites/{site_id}/layout", json=bad).status_code == 422


def test_solar_for_placed_kw(api, upstream):
    site_id = api.post("/sites", json={"name": "Sun", "lat": LAT, "lon": LON}).json()["id"]
    res = api.get(f"/sites/{site_id}/solar", params={"kw": 12}).json()
    assert res["value"]["system_kw"] == 12
    assert upstream["pvwatts"].calls.last.request.url.params["system_capacity"] == "12.0"
    api.get(f"/sites/{site_id}/solar", params={"kw": 12})
    assert upstream["pvwatts"].call_count == 1  # cached per kW


def test_sandbox_saves_layouts_like_sites_without_any_data_calls(api, upstream):
    box = api.post("/sandboxes", json={"name": "Just for fun"}).json()
    assert box["plot"] == "flat"
    assert [b["id"] for b in api.get("/sandboxes").json()] == [box["id"]]

    layout = {
        "blocks": [{"id": "a", "type": "commons", "position": [3, 0, 4], "rotation_y": 1.2}],
        "scene": {"flip": True, "ground_y": 0, "units_per_m": 1},
    }
    saved = api.put(f"/sandboxes/{box['id']}/layout", json=layout).json()
    assert saved["sandbox_id"] == box["id"] and saved["site_id"] is None
    again = api.get(f"/sandboxes/{box['id']}/layout").json()
    assert again["blocks"] == saved["blocks"]

    moved = api.patch(
        f"/sandboxes/{box['id']}", json={"plot": "/files/splats/sample-valley.spz"}
    ).json()
    assert moved["plot"].endswith("sample-valley.spz") and moved["name"] == "Just for fun"

    assert len(upstream.calls) == 0  # sandbox never touches a data source
    assert api.delete(f"/sandboxes/{box['id']}").status_code == 204
    assert api.get(f"/sandboxes/{box['id']}/layout").status_code == 404


def test_land_and_scan_layouts_are_separate(api, upstream):
    sid = api.post("/sites", json={"name": "Two frames", "lat": LAT, "lon": LON}).json()["id"]
    scan = {"blocks": [{"id": "s", "type": "cabin", "position": [0.1, 0, 0.2]}]}
    land = {"blocks": [{"id": "l", "type": "commons", "position": [12, 0, -30]}]}
    api.put(f"/sites/{sid}/layout", json=scan)
    api.put(f"/sites/{sid}/layout", params={"frame": "land"}, json=land)
    assert api.get(f"/sites/{sid}/layout").json()["blocks"][0]["id"] == "s"
    assert (
        api.get(f"/sites/{sid}/layout", params={"frame": "land"}).json()["blocks"][0]["id"] == "l"
    )
    assert api.get(f"/sites/{sid}/layout", params={"frame": "moon"}).status_code == 422


def test_fit_report_for_a_point(api, upstream):
    res = api.get("/fit", params={"lat": LAT, "lon": LON})
    assert res.status_code == 200
    uses = {u["use"]: u for u in res.json()["uses"]}
    assert set(uses) == {"homestead", "food", "solar", "community"}
    home = {c["id"]: c for c in uses["homestead"]["checks"]}
    assert home["flood"]["status"] == "pass"  # recorded FEMA answer: zone X, minimal
    assert home["slope"]["source"]


def sda_by_query(request):
    """The recorded SDA answer for whichever query was sent: point, soil map or its units."""
    sql = request.content.decode()
    if "mupolygongeo" in sql:
        return httpx.Response(200, json=fixture_json("sda_soilmap_polygons.json"))
    if "CROSS APPLY" in sql:
        return httpx.Response(200, json=fixture_json("sda_soilmap_units.json"))
    return httpx.Response(200, json=fixture_json("ssurgo_sda.json"))


def test_site_fit_judges_septic_over_the_parcel(api, upstream, monkeypatch):
    upstream.routes["ssurgo"].side_effect = sda_by_query

    async def no_dem(*_args):
        raise LandError("3DEP offline")

    monkeypatch.setattr("app.main.parcel_slope", no_dem)
    site = api.post("/sites", json={"name": "Lot", "lat": LAT, "lon": LON}).json()
    ring = [(-112.3125, 34.6185), (-112.3075, 34.6185), (-112.3075, 34.6215), (-112.3125, 34.6215)]
    api.patch(f"/sites/{site['id']}", json={"boundary": ring})
    uses = {u["use"]: u for u in api.get(f"/sites/{site['id']}/fit").json()["uses"]}
    home = {c["id"]: c for c in uses["homestead"]["checks"]}
    # 14% of the parcel (about 2 ha) is Wineg, somewhat limited: room for a field, with care.
    assert home["septic"]["status"] == "watch"
    assert home["septic"]["value"].startswith("Of the parcel: 14% somewhat limited, 86% very")
    assert home["buildable"]["status"] == "unknown" and "3DEP offline" in home["buildable"]["value"]


@pytest.mark.parametrize(
    "body",
    [
        {"name": "   ", "lat": 34.5, "lon": -112.4},
        {"name": "a\x00b", "lat": 34.5, "lon": -112.4},
        {"name": "x", "lat": 34.5, "lon": -112.4, "splat_url": "javascript:alert(1)"},
        {"name": "x", "lat": 34.5, "lon": -112.4, "splat_url": "/" + "a" * 600},
    ],
)
def test_bad_site_fields_are_refused(api, body):
    assert api.post("/sites", json=body).status_code == 422


def test_names_are_one_line_of_text(api):
    site = api.post("/sites", json={"name": "  Oak \n View  ", "lat": 34.5, "lon": -112.4})
    assert site.json()["name"] == "Oak View"


def test_nan_in_a_body_is_a_json_422(settings):
    with TestClient(create_app(settings), raise_server_exceptions=False) as c:
        res = c.post(
            "/sites",
            content='{"name":"x","lat":NaN,"lon":0}',
            headers={"content-type": "application/json"},
        )
    assert res.status_code == 422 and "detail" in res.json()
    assert "input" not in json.dumps(res.json())  # the body isn't echoed back


@pytest.mark.parametrize("bad", ["NaN", "Infinity", "-Infinity"])
def test_a_layout_with_non_finite_numbers_is_refused(api, bad):
    site = api.post("/sites", json={"name": "x", "lat": 34.5, "lon": -112.4}).json()
    body = f'{{"blocks":[{{"id":"a","type":"tank","position":[{bad},0,0]}}]}}'
    res = api.put(
        f"/sites/{site['id']}/layout?frame=land",
        content=body,
        headers={"content-type": "application/json"},
    )
    assert res.status_code == 422
    assert api.get(f"/sites/{site['id']}/layout?frame=land").status_code in (200, 404)


@pytest.mark.parametrize(
    ("ring", "why"),
    [
        ([[-179.99, 51.8], [179.99, 51.8], [179.99, 51.82], [-179.99, 51.82]], "180th"),
        ([[-120, 30], [-90, 30], [-90, 45], [-120, 45]], "2,000"),
    ],
)
def test_boundaries_that_cant_be_a_parcel(api, ring, why):
    site = api.post("/sites", json={"name": "x", "lat": 40, "lon": -100}).json()
    res = api.patch(f"/sites/{site['id']}", json={"boundary": ring})
    assert res.status_code == 422 and why in json.dumps(res.json())
