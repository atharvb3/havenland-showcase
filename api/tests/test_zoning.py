"""Zoning: the district from each county's or city's own layer (recorded answers), and the cited
rules entered from the ordinances."""

import pytest
import respx

from app import zoning
from tests.conftest import fixture_json

EMPTY = {"features": []}


def route(router, county: str, **layers):
    router.get(zoning.COUNTIES).respond(json=fixture_json(f"zoning_county_{county}.json"))
    for url, name in layers.items():
        router.get(getattr(zoning, url)).respond(json=fixture_json(name) if name else EMPTY)


async def test_yavapai_district_and_its_cited_rules(client):
    with respx.mock(assert_all_called=True) as router:
        route(router, "yavapai", YAVAPAI="zoning_yavapai_oakview.json")
        z = await zoning.zoning_at(client, 34.6822, -112.5306)
    assert (z.status, z.county, z.district) == ("zoned", "Yavapai County", "R1L-175")
    rules = {r.id: r for r in z.rules}
    # §410's table, density 175 (ordinance p. 38).
    assert rules["min_lot_sqft"].value == 175_000
    assert (rules["front_ft"].value, rules["rear_ft"].value) == (50, 50)
    assert (rules["side_ft"].value, rules["street_side_ft"].value) == (30, 50)
    assert (rules["max_height_ft"].value, rules["max_stories"].value) == (30, 2)
    assert rules["max_coverage_pct"].value == 10
    assert rules["front_ft"].cite.page == "38" and "§410" in rules["front_ft"].cite.section
    assert rules["adu"].cite.section.startswith("§537")
    assert rules["farm_animals_min_sqft"].value == 70_000
    assert "non-commercial" in (z.licence or "")
    assert all(r.cite.url.startswith("https://") for r in z.rules)


@pytest.mark.parametrize(
    "code, expect",
    [
        ("R1L-10A", {"min_lot_sqft": 435_600, "side_ft": 50, "max_coverage_pct": 5}),
        ("RCU-2A", {"min_lot_sqft": 87_120, "front_ft": 50, "max_coverage_pct": 10}),
        ("RMM-35", {"min_lot_sqft": 35_000, "side_ft": 20, "max_coverage_pct": 15}),
        ("R1-7.5", {"min_lot_sqft": 7_500, "front_ft": 20, "max_coverage_pct": 50}),
    ],
)
def test_yavapai_density_rows(code, expect):
    _, rules, _ = zoning.yavapai_rules(code)
    got = {r.id: r.value for r in rules}
    for k, v in expect.items():
        assert got[k] == v, (code, k)


def test_yavapai_without_density_uses_district_10_and_unknown_families_say_so():
    _, rules, notes = zoning.yavapai_rules("R1L")
    assert {r.id: r.value for r in rules}["min_lot_sqft"] == 10_000
    assert "Density District 10" in notes[0]
    # RCU's table only lists two acres and up.
    assert zoning.yavapai_rules("RCU-10")[1] == []
    name, rules, notes = zoning.yavapai_rules("C2-1")
    assert (name, rules) == (None, []) and "aren't entered yet" in notes[0]


async def test_inside_a_yavapai_town_is_unknown_not_a_district(client):
    with respx.mock as router:
        route(router, "yavapai", YAVAPAI="zoning_yavapai_prescott.json")
        z = await zoning.zoning_at(client, 34.54, -112.4685)
    assert z.status == "unknown" and z.district is None
    assert "incorporated town" in z.notes[0]


async def test_gallatin_says_unzoned_outright(client):
    with respx.mock as router:
        route(router, "gallatin", GALLATIN="zoning_gallatin_oldcoach.json")
        z = await zoning.zoning_at(client, 46.0457, -111.3976)
    assert (z.status, z.jurisdiction) == ("unzoned", "Gallatin County")
    # An empty answer (a city hole, a street) is unknown, never unzoned.
    with respx.mock as router:
        route(router, "gallatin", GALLATIN=None)
        z = await zoning.zoning_at(client, 45.89, -111.55)
    assert z.status == "unknown"


async def test_baxter_city_zoning_inside_mountain_home(client):
    with respx.mock as router:
        route(
            router,
            "baxter",
            MH_LIMITS="zoning_mh_limits_in.json",
            MH_ZONING="zoning_mh_zone_r2.json",
        )
        z = await zoning.zoning_at(client, 36.33, -92.38)
    assert (z.status, z.jurisdiction, z.district) == ("zoned", "City of Mountain Home", "R-2")
    rules = {r.id: r for r in z.rules}
    assert rules["front_ft"].value == 30 and rules["rear_ft"].value == 25
    assert rules["max_height_ft"].value == 50 and rules["front_ft"].cite.page == "12"
    assert any("Appendix A" in n for n in z.notes)


async def test_baxter_outside_the_city_has_no_county_zoning_but_a_grading_permit(client):
    with respx.mock as router:
        route(router, "baxter", MH_LIMITS="zoning_mh_limits_out.json")
        z = await zoning.zoning_at(client, 36.3747, -92.4184)
    assert z.status == "no_county_zoning"  # not "unzoned": the code doesn't say so outright
    assert z.rules == []
    assert z.other_rules[0].id == "grading_permit_acres" and z.other_rules[0].value == 1
    assert z.other_rules[0].cite.section.startswith("§1320.01")


async def test_counties_not_read_yet_and_failures_are_unknown(client):
    with respx.mock as router:
        route(router, "douglas_mo")
        z = await zoning.zoning_at(client, 37.0, -92.5)
    assert (z.status, z.county) == ("unknown", "Douglas County")
    with respx.mock as router:
        router.get(zoning.COUNTIES).respond(json=fixture_json("zoning_county_yavapai.json"))
        router.get(zoning.YAVAPAI).respond(500)
        z = await zoning.zoning_at(client, 34.6822, -112.5306)
    assert z.status == "unknown" and "didn't answer" in z.notes[0]


def test_city_codes_read_like_the_ordinance():
    assert zoning._mh_code("R 2") == "R-2"
    assert zoning._mh_code("R 1A") == "R-1A"
    assert zoning._mh_code("C 2A") == "C-2A"


async def test_bridger_canyon_ae_rules_from_the_2024_regulation(client):
    with respx.mock as router:
        route(router, "gallatin", GALLATIN="zoning_gallatin_bridger_ae.json")
        z = await zoning.zoning_at(client, 45.72967, -110.88654)
    assert (z.status, z.district) == ("zoned", "AEPD20")
    assert z.district_name == "Agriculture Exclusive (AE)"
    assert z.jurisdiction == "Bridger Canyon Zoning District (Gallatin County)"
    rules = {r.id: r for r in z.rules}
    # §4.4, PDF pp. 22-23 of the regulation as amended February 8, 2024.
    assert rules["min_lot_sqft"].value == 40 * 43_560
    assert (rules["front_ft"].value, rules["side_ft"].value, rules["rear_ft"].value) == (25, 25, 25)
    assert (rules["road_setback_ft"].value, rules["water_setback_ft"].value) == (125, 150)
    assert (
        rules["max_height_ft"].value == 35
        and "25 feet with a flatter" in rules["max_height_ft"].text
    )
    assert rules["adu"].value == 1200 and rules["adu"].cite.section == "§4.2.c, §12.2"
    assert (
        rules["min_lot_sqft"].cite.section == "§4.4.a" and rules["min_lot_sqft"].cite.page == "22"
    )
    assert "2024" in rules["min_lot_sqft"].cite.edition
    assert any("one dwelling per 20 acres through a PUD" in n for n in z.notes)


def test_bridger_canyon_rf_has_no_adu_and_base_area_isnt_entered():
    name, rules, notes = zoning.bridger_rules("RF-PD-20")
    assert name == "Recreation and Forestry (RF)"
    assert "adu" not in {r.id for r in rules} and "no accessory dwelling" in notes[0]
    assert {r.id: r for r in rules}["min_lot_sqft"].cite.section == "§5.4.a"
    name, rules, notes = zoning.bridger_rules("B-3")
    assert name is None and rules == [] and "aren't entered yet" in notes[0]
