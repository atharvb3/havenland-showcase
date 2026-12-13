"""County parcel lookup, with recorded answers (owner fields redacted) from real listings:
3655 Oak View Ln, Prescott AZ (a 4.27-acre listing) and 1321 Webber Rd, Mountain Home AR."""

import json

import httpx
import pytest
import respx
from fastapi.testclient import TestClient

from app import parcels, zoning
from app.main import create_app
from tests.conftest import fixture_json

YAVAPAI, MONTANA, ARKANSAS = (s.url for s in parcels.SERVICES[:3])
OAK_VIEW = (34.682742, -112.530327)
WEBBER = (36.375279, -92.424477)


def empty() -> dict:
    return {"type": "FeatureCollection", "features": []}


def quiet_neighbours(router=respx) -> None:
    """The county layers whose boxes reach Oak View too (Mohave, Coconino): nothing there."""
    for svc in parcels.services_at(*OAK_VIEW):
        if svc.url != YAVAPAI:
            router.get(svc.url).respond(json=empty())


@respx.mock
async def test_a_yavapai_listing_matches_its_parcel(client, tmp_path):
    route = respx.get(YAVAPAI).respond(json=fixture_json("parcel_yavapai_oakview.json"))
    p = await parcels.parcel_at(client, tmp_path, *OAK_VIEW)
    assert (p.parcel_id, p.county, p.state) == ("100-17-015G", "Yavapai", "AZ")
    assert p.acres_assessor == 4.27 and p.acres_mapped == pytest.approx(4.27, abs=0.02)
    assert p.zoning == "R1L-175"
    assert "not a survey" in p.note and "nearest" not in p.note
    # Nothing about the owner comes through.
    assert "REDACTED" not in p.model_dump_json() and not hasattr(p, "owner")
    params = route.calls[0].request.url.params
    assert params["geometry"] == "-112.530327,34.682742" and params["outSR"] == "4326"
    # Cached per point: no second request.
    await parcels.parcel_at(client, tmp_path, *OAK_VIEW)
    assert route.call_count == 1


@respx.mock
async def test_an_address_point_on_the_road_finds_the_nearest_parcel(client, tmp_path):
    route = respx.get(ARKANSAS).mock(
        side_effect=[
            httpx.Response(200, json=empty()),  # the point sits on Webber Road itself
            httpx.Response(200, json=fixture_json("parcel_arkansas_webber_near.json")),
        ]
    )
    p = await parcels.parcel_at(client, tmp_path, *WEBBER)
    assert route.call_count == 2
    near = route.calls[1].request.url.params
    assert near["distance"] == str(parcels.NEAR_M) and near["units"] == "esriSRUnit_Meter"
    assert p.county == "Baxter" and p.parcel_id
    assert "outside any parcel" in p.note and "check it's the right parcel" in p.note


def test_holes_and_pieces_are_reported_not_drawn():
    square = lambda x0, y0, s: [[x0, y0], [x0 + s, y0], [x0 + s, y0 + s], [x0, y0 + s], [x0, y0]]  # noqa: E731
    holed = {"type": "Polygon", "coordinates": [square(0, 45, 0.01), square(0.002, 45.002, 0.002)]}
    p = parcels.pick_polygon(holed)
    assert p["holes"] == 1 and p["other_pieces"] == 0
    full = parcels.area_m2([tuple(x) for x in square(0, 45, 0.01)[:-1]])
    assert p["net_m2"] == pytest.approx(full * 0.96, rel=0.01)  # 4% cut out
    multi = {"type": "MultiPolygon", "coordinates": [[square(0, 45, 0.001)], [square(1, 45, 0.01)]]}
    p = parcels.pick_polygon(multi)
    assert p["other_pieces"] == 1 and p["ring"][0][0] == 1  # the larger piece is drawn


def test_a_detailed_outline_is_simplified_to_fit_a_boundary():
    import math

    # A 2,000-point circle of ~200 m radius.
    ring = [
        (-111 + 0.0026 * math.cos(t / 318.3), 45 + 0.0018 * math.sin(t / 318.3))
        for t in range(2000)
    ]
    out = parcels.simplify(ring)
    assert len(out) <= parcels.MAX_POINTS
    assert parcels.area_m2(out) == pytest.approx(parcels.area_m2(ring), rel=0.002)


def test_only_services_covering_the_point_are_asked():
    here = parcels.services_at(*OAK_VIEW)
    assert here[0].covers == "Yavapai County, AZ" and {s.state for s in here} == {"AZ"}
    assert [s.state for s in parcels.services_at(45.68, -111.04)] == ["MT"]
    assert parcels.services_at(40.0, -88.3) == []  # Illinois: none yet


@pytest.fixture
def api(settings):
    with respx.mock(assert_all_called=False) as router:
        router.get(YAVAPAI).respond(json=fixture_json("parcel_yavapai_oakview.json"))
        quiet_neighbours(router)
        with TestClient(create_app(settings)) as c:
            yield c


def test_endpoint_and_saving_a_county_parcel_on_a_site(api):
    res = api.get("/parcels/at", params={"lat": OAK_VIEW[0], "lon": OAK_VIEW[1]})
    assert res.status_code == 200
    rec = res.json()
    assert rec["parcel_id"] == "100-17-015G" and "REDACTED" not in json.dumps(rec)

    site = api.post("/sites", json={"name": "Oak View", "lat": OAK_VIEW[0], "lon": OAK_VIEW[1]})
    sid = site.json()["id"]
    source = {k: rec[k] for k in ("parcel_id", "county", "state", "acres_assessor", "legal")}
    source |= {
        "zoning": rec["zoning"],
        "source": rec["source"],
        "retrieved_at": rec["retrieved_at"],
    }
    saved = api.patch(f"/sites/{sid}", json={"boundary": rec["ring"], "parcel_source": source})
    assert saved.status_code == 200
    body = api.get(f"/sites/{sid}").json()
    assert body["parcel_source"]["zoning"] == "R1L-175"
    assert body["parcel"]["acres"] == pytest.approx(4.27, abs=0.02)
    # Redrawing the boundary by hand: it isn't the county's parcel any more.
    api.patch(f"/sites/{sid}", json={"boundary": rec["ring"][:-1]})
    assert api.get(f"/sites/{sid}").json()["parcel_source"] is None


def test_no_service_here_says_so(api):
    res = api.get("/parcels/at", params={"lat": 40.0, "lon": -88.3})
    assert res.status_code == 404 and "draw the boundary" in res.json()["detail"]


@respx.mock
async def test_a_montana_listing_matches_its_parcel(client, tmp_path):
    # 12598 Old Coach Rd, Three Forks MT: a 10-acre listing; the state's address point.
    respx.get(MONTANA).respond(json=fixture_json("parcel_montana_oldcoach.json"))
    p = await parcels.parcel_at(client, tmp_path, 46.045695, -111.397555)
    assert (p.parcel_id, p.county, p.state) == ("06120906101010000", "Gallatin", "MT")
    assert p.acres_assessor == pytest.approx(9.988) and p.acres_mapped == pytest.approx(
        9.95, abs=0.02
    )
    # The subdivision is already in the legal description: said once.
    assert p.legal.count("PONDEROSA PINES") == 1
    assert "REDACTED" not in p.model_dump_json()


STATE_SAMPLES = {
    # state: (point, parcel id, county, assessor acres, a word in the legal text or None)
    "CO": ((38.88450, -105.40340), "21795", "Park", 1.8, "ECHO VALLEY ESTATES"),
    "NC": ((35.80, -82.68), "9706867361", "Madison", None, None),
    "VT": ((44.56434, -72.95093), "660-209-10781", None, 16.0, "Town of Underhill"),
    "UT": ((40.65368, -111.27996), "HSFS-1-X", "Summit", None, None),
    "WA": ((48.30, -117.70), "2566415", "Stevens", None, None),
    "WI": ((44.90, -89.90), "01228052220999", "Marathon", 38.75, "Town Of Cassel"),
    "IN": ((40.30, -86.95), "79-14-02-200-001.000-011", "Tippecanoe", None, "Randolph Township"),
    "ID": ((43.45, -116.45), "S2203110000", "Ada", 649.72998046875, None),
    # Deed acres 0 in the record reads as unknown, not zero.
    "TN": ((36.21776, -85.60482), "071 016 00401 000 2027", "Putnam", None, "Lot 002"),
    "NY": ((42.61, -75.13), "174.00-1-37.01", "Otsego", 147.55, "New Lisbon"),
    "VA": ((37.10, -80.90), "051-1-12", "Pulaski", None, None),
    "DE": ((38.75, -75.55), "430-16.00-172.00", "Sussex", None, None),
    "MD": ((39.65, -77.60), "2207035489", "Washington", 12.88, "CAVE HILL"),
    "NJ": ((39.60, -75.20), "1714_55_19_QFARM", "Salem", 262.5, "Block 55 Lot 19"),
    "WV": ((38.90, -80.60), "04-07-011B-0009-0005", "Braxton", None, "258.67AC"),
    "MA": ((42.45, -72.95), "027.0-0023-0000.0", None, 15.0, "Cummington"),
    "CT": ((41.90, -72.05), "11-19-1", None, 151.0, "Eastford"),
    "ME": ((44.20, -70.30), "R16024000000", "Androscoggin", None, "Minot"),
    "NH": ((43.40, -71.90), "013-065-000", "Merrimack", None, "Wilmot"),
    "NE": ((41.40, -99.70), "041000514485", "Custer", 160.0, "BROKEN BOW TWP"),
    "FL": ((29.33, -82.62), "0368600000", "Levy", 640.0, "0640.00 ACRES"),
    "HI": ((19.53, -155.045), "316039013", "Hawaii", None, None),
    "MN": ((46.3125, -95.835), "27111-57000220136000", "Otter Tail", None, "Twp-133"),
    "ND": ((46.95, -98.95), "38093-611311000", "Stutsman", None, "Windsor Twp"),
    "OH": ((40.58, -81.86), "39075-0600487000", "Holmes", 5.85, None),
    "WY": ((44.85, -106.85), "56830330000300", "Sheridan", 245.97, "T56N R83W"),
}


@pytest.mark.parametrize("state", STATE_SAMPLES)
@respx.mock
async def test_each_statewide_service_reads_its_parcel(client, tmp_path, state):
    (lat, lon), pid, county, acres, legal = STATE_SAMPLES[state]
    # Boxes overlap along some borders (NC and TN): the state's own service is among them.
    here = parcels.services_at(lat, lon)
    svc = next(s for s in here if s.state == state)
    for other in here:  # neighbours whose boxes reach this point too: nothing there
        respx.get(other.url).respond(json=empty())
    respx.get(svc.url).respond(json=fixture_json(f"parcel_{state.lower()}_sample.json"))
    p = await parcels.parcel_at(client, tmp_path, lat, lon)
    want = round(acres, 5) if acres is not None else None  # the roll's own precision
    assert (p.parcel_id, p.county, p.state, p.acres_assessor) == (pid, county, state, want)
    assert p.acres_mapped > 0 and len(p.ring) >= 3
    if legal:
        assert legal in p.legal
    # Recorded with the owner fields redacted; none of them may come through.
    assert "REDACTED" not in p.model_dump_json()


def test_record_links_and_land_use_come_through():
    co = parcels.SERVICES[3].read({"landUseDsc": "Residential", "URL": "javascript:alert(1)"})
    assert co["land_use"] == "Residential" and co["record_url"] is None  # only http(s) links
    wa = next(s for s in parcels.SERVICES if s.state == "WA")
    assert wa.read({"COUNTY_NM": "63"})["county"] == "Spokane"
    assert wa.read({"COUNTY_NM": "xx"})["county"] is None
    assert len(parcels.WA_COUNTIES) == 39
    tn = next(s for s in parcels.SERVICES if s.state == "TN")
    rec = tn.read(
        {"PARCELID": "071 016    00401 000", "LINK_TPAD": "https://assessment.cot.tn.gov/x"}
    )
    assert rec["parcel_id"] == "071 016 00401 000" and rec["record_url"].startswith("https://")


def test_coverage_is_listed(api):
    rows = api.get("/parcels/coverage").json()
    assert {r["state"] for r in rows} >= {
        "AZ",
        "MT",
        "AR",
        "CO",
        "NC",
        "VT",
        "UT",
        "WA",
        "WI",
        "IN",
    }
    detail = api.get("/parcels/at", params={"lat": 40.0, "lon": -88.3}).json()["detail"]
    assert "Wisconsin" in detail and "Vermont" in detail


@respx.mock
async def test_a_service_error_is_raised_not_cached(client, tmp_path):
    route = respx.get(YAVAPAI).respond(json={"error": {"code": 500, "message": "boom"}})
    with pytest.raises(parcels.AdapterError, match="answered"):
        await parcels.parcel_at(client, tmp_path, *OAK_VIEW)
    route.respond(json=fixture_json("parcel_yavapai_oakview.json"))
    assert (await parcels.parcel_at(client, tmp_path, *OAK_VIEW)).parcel_id == "100-17-015G"


@respx.mock
async def test_no_parcel_at_a_point_is_remembered(client, tmp_path):
    quiet_neighbours()
    route = respx.get(YAVAPAI).respond(json=empty())
    assert await parcels.parcel_at(client, tmp_path, *OAK_VIEW) is None
    assert route.call_count == 2  # at the point, then within NEAR_M
    assert await parcels.parcel_at(client, tmp_path, *OAK_VIEW) is None
    assert route.call_count == 2


@respx.mock
async def test_broken_geometries_are_skipped(client, tmp_path):
    feats = [
        {"type": "Feature", "properties": {}, "geometry": None},
        {"type": "Feature", "properties": {}, "geometry": {"type": "Point", "coordinates": [0, 0]}},
        {
            "type": "Feature",
            "properties": {},
            "geometry": {"type": "Polygon", "coordinates": [[["x", 1]]]},
        },
    ]
    quiet_neighbours()
    respx.get(YAVAPAI).respond(json={"type": "FeatureCollection", "features": feats})
    assert await parcels.parcel_at(client, tmp_path, *OAK_VIEW) is None


def test_endpoint_errors(settings):
    with respx.mock(assert_all_called=False) as router:
        router.get(YAVAPAI).respond(status_code=503)
        quiet_neighbours(router)
        with TestClient(create_app(settings)) as c:
            res = c.get("/parcels/at", params={"lat": OAK_VIEW[0], "lon": OAK_VIEW[1]})
            assert res.status_code == 502
            assert c.get("/parcels/at", params={"lat": 91, "lon": 0}).status_code == 422
    with respx.mock(assert_all_called=False) as router:
        router.get(YAVAPAI).respond(json=empty())
        router.get(zoning.COUNTIES).respond(json=fixture_json("census_county_yavapai.json"))
        quiet_neighbours(router)
        with TestClient(create_app(settings)) as c:
            res = c.get("/parcels/at", params={"lat": OAK_VIEW[0], "lon": OAK_VIEW[1]})
            assert res.status_code == 404 and "No parcel here" in res.json()["detail"]
            assert "Yavapai County, AZ" in res.json()["detail"]


def test_a_saved_parcel_source_is_validated(api):
    sid = api.post("/sites", json={"name": "x", "lat": OAK_VIEW[0], "lon": OAK_VIEW[1]}).json()[
        "id"
    ]
    ring = [[-112.531, 34.682], [-112.529, 34.682], [-112.529, 34.684], [-112.531, 34.684]]
    t = "2026-10-26T00:00:00+00:00"
    bad = {"state": "AZ", "source": "s", "retrieved_at": t, "record_url": "javascript:alert(1)"}
    res = api.patch(f"/sites/{sid}", json={"boundary": ring, "parcel_source": bad})
    assert res.status_code == 422  # only http(s) record links
    ok = {**bad, "record_url": "https://example.org/p/1", "parcel_id": "A + B"}
    assert (
        api.patch(f"/sites/{sid}", json={"boundary": ring, "parcel_source": ok}).status_code == 200
    )


@pytest.mark.parametrize(
    "change",
    [
        {"retrieved_at": "not a date"},
        {"acres_assessor": -5},
        {"source": ""},
    ],
)
def test_forged_parcel_records_are_refused(api, change):
    sid = api.post("/sites", json={"name": "x", "lat": OAK_VIEW[0], "lon": OAK_VIEW[1]}).json()
    ring = [[-112.531, 34.682], [-112.529, 34.682], [-112.529, 34.684], [-112.531, 34.684]]
    src = {"state": "AZ", "source": "s", "retrieved_at": "2026-10-26T00:00:00+00:00", **change}
    res = api.patch(f"/sites/{sid['id']}", json={"boundary": ring, "parcel_source": src})
    assert res.status_code == 422


def test_a_parcel_record_comes_with_its_outline(api):
    sid = api.post("/sites", json={"name": "x", "lat": OAK_VIEW[0], "lon": OAK_VIEW[1]}).json()
    src = {"state": "AZ", "source": "s", "retrieved_at": "2026-10-26T00:00:00+00:00"}
    res = api.patch(f"/sites/{sid['id']}", json={"parcel_source": src})
    assert res.status_code == 422 and "boundary" in json.dumps(res.json())


@respx.mock
async def test_cached_answers_expire(client, tmp_path):
    import os
    import time

    quiet_neighbours()
    route = respx.get(YAVAPAI).respond(json=empty())
    assert await parcels.parcel_at(client, tmp_path, *OAK_VIEW) is None
    [cached] = (tmp_path / "parcels").glob("*.json")
    old = time.time() - (parcels.MISS_TTL_DAYS + 1) * 86400
    os.utime(cached, (old, old))
    route.respond(json=fixture_json("parcel_yavapai_oakview.json"))
    assert (await parcels.parcel_at(client, tmp_path, *OAK_VIEW)).parcel_id == "100-17-015G"


@respx.mock
async def test_an_exact_hit_next_door_beats_a_near_one_across_a_state_line(client, tmp_path):
    # A point both the NC and TN boxes cover. NC has a parcel only within 40 m (across the
    # line); TN has the one under the point. TN's must win, though NC is asked first.
    lat, lon = 35.80, -82.68
    nc = next(s for s in parcels.services_at(lat, lon) if s.state == "NC")
    tn = next(s for s in parcels.services_at(lat, lon) if s.state == "TN")
    empty = {"type": "FeatureCollection", "features": []}
    respx.get(nc.url).mock(
        side_effect=lambda req: httpx.Response(
            200,
            json=fixture_json("parcel_nc_sample.json") if "distance" in req.url.params else empty,
        )
    )
    respx.get(tn.url).respond(json=fixture_json("parcel_tn_sample.json"))
    p = await parcels.parcel_at(client, tmp_path, lat, lon)
    assert p.state == "TN"


def test_a_miss_in_a_partial_layer_names_its_gaps(api):
    with respx.mock(assert_all_called=False) as router:
        for svc in parcels.services_at(35.96, -83.92):  # TN, and NC's box reaches it too
            router.get(svc.url).respond(json={"type": "FeatureCollection", "features": []})
        router.get(zoning.COUNTIES).respond(json=county("47093", "Knox County"))
        res = api.get("/parcels/at", params={"lat": 35.96, "lon": -83.92})  # Knoxville
    detail = res.json()["detail"]
    assert res.status_code == 404 and "Knox" in detail
    assert "North Carolina" not in detail  # NC's box reaches Knoxville; its layer isn't named


def county(geoid: str, name: str) -> dict:
    return {"features": [{"attributes": {"GEOID": geoid, "NAME": name}}]}


def test_a_miss_in_a_state_with_no_layer_names_that_state(api):
    lat, lon = 32.40, -104.20  # southeast New Mexico, inside Texas's map box
    with respx.mock(assert_all_called=False) as router:
        for svc in parcels.services_at(lat, lon):
            router.get(svc.url).respond(json={"type": "FeatureCollection", "features": []})
        router.get(zoning.COUNTIES).respond(json=county("35015", "Eddy County"))
        res = api.get("/parcels/at", params={"lat": lat, "lon": lon})
    detail = res.json()["detail"]
    assert res.status_code == 404 and "covers NM yet (Eddy County)" in detail
    assert "Texas" not in detail


@respx.mock
async def test_maines_unorganized_territory_has_its_own_layer(client, tmp_path):
    lat, lon = 45.90, -69.60  # a township in the North Maine Woods
    towns, unorganized = (s for s in parcels.services_at(lat, lon) if s.state == "ME")
    respx.get(towns.url).respond(json=empty())  # no town government out here
    respx.get(unorganized.url).respond(json=fixture_json("parcel_me_unorganized_sample.json"))
    p = await parcels.parcel_at(client, tmp_path, lat, lon)
    assert (p.parcel_id, p.state, p.acres_assessor) == ("21820011", "ME", None)
    assert "PI073" in p.legal and p.acres_mapped > 5_000 and "nearest" not in p.note
    assert "REDACTED" not in p.model_dump_json()


def test_codes_and_units_read_as_words_and_acres():
    md = next(s for s in parcels.SERVICES if s.state == "MD")
    assert md.read({"JURSCODE": "PRIN", "ACRES": "43560", "LUOM": "S"})["county"] == (
        "Prince George's"
    )
    assert md.read({"ACRES": "43560", "LUOM": "S"})["acres"] == 1.0  # square feet
    assert md.read({"ACRES": "3", "LUOM": None})["acres"] is None  # units unknown
    wv = next(s for s in parcels.SERVICES if s.state == "WV")
    assert [wv.read({"CountyID": c})["county"] for c in ("01", "27", "55", "xx")] == [
        "Barbour",
        "McDowell",
        "Wyoming",
        None,
    ]
    assert len(parcels.WV_COUNTIES) == 55 and len(parcels.NH_COUNTIES) == 10
    assert len(parcels.NE_COUNTIES) == 93
    assert [parcels.NE_COUNTIES[n] for n in (55, 109, 117, 157, 185)] == [
        "Douglas",
        "Lancaster",
        "McPherson",
        "Scotts Bluff",
        "York",
    ]
    ny = next(s for s in parcels.SERVICES if s.state == "NY")
    assert ny.read({"COUNTY_NAME": "StLawrence"})["county"] == "St Lawrence"
    va = next(s for s in parcels.SERVICES if s.state == "VA")
    assert va.read({"LOCALITY": "Bedford Town"})["county"] is None
    assert va.read({"LOCALITY": "Bedford Town"})["legal"] == "Bedford Town"


def test_a_ring_pinched_at_a_corner_is_drawn_as_its_larger_loop():
    # A figure-eight: a 1 km square and a 0.5 km square meeting at one corner, the way two
    # surveyed tracts joined at a point come through as one ring.
    big = [(0.0, 45.0), (0.0127, 45.0), (0.0127, 45.009), (0.0, 45.009)]
    small = [(0.0127, 45.009), (0.019, 45.009), (0.019, 45.0135), (0.0127, 45.0135)]
    ring = [*big[:3], *small, big[2], big[3], big[0]]
    p = parcels.pick_polygon({"type": "Polygon", "coordinates": [[list(x) for x in ring]]})
    assert p is not None and p["other_pieces"] == 1
    assert p["net_m2"] == pytest.approx(parcels.area_m2(big), rel=1e-6)
    assert p["other_m2"] == pytest.approx(parcels.area_m2(small[:4]), rel=1e-6)


@pytest.mark.parametrize(
    ("half", "point", "pid", "county", "acres"),
    [
        ("western", (33.55, -90.60), "128 -27-00-009.00", "Sunflower", 126.9),
        ("eastern", (33.10, -89.00), "141330006 0000100", "Winston", 11.5),
    ],
)
@respx.mock
async def test_mississippi_comes_in_two_halves(client, tmp_path, half, point, pid, county, acres):
    here = parcels.services_at(*point)
    for other in here:
        respx.get(other.url).respond(json=empty())
    svc = next(s for s in here if s.covers == f"Mississippi ({half} counties)")
    fixture = f"parcel_ms_{'west' if half == 'western' else 'east'}_sample.json"
    respx.get(svc.url).respond(json=fixture_json(fixture))
    p = await parcels.parcel_at(client, tmp_path, *point)
    assert (p.parcel_id, p.county, p.state, p.acres_assessor) == (pid, county, "MS", acres)
    assert "  " not in p.legal and "REDACTED" not in p.model_dump_json()


def test_florida_and_wyoming_name_their_counties():
    fl = next(s for s in parcels.SERVICES if s.state == "FL")
    assert [fl.read({"CO_NO": n})["county"] for n in (11, 23, 48, 77, 0)] == [
        "Alachua",
        "Miami-Dade",
        "Levy",
        "Washington",
        None,  # rows not joined to the tax roll
    ]
    assert len(parcels.FL_COUNTIES) == 67
    assert fl.read({"LND_SQFOOT": "0"})["acres"] is None
    wy = next(s for s in parcels.SERVICES if s.state == "WY")
    assert [wy.read({"jurisdicti": j})["county"] for j in ("BIGHORN", "SHERIDAN")] == [
        "Big Horn",
        "Sheridan",
    ]
