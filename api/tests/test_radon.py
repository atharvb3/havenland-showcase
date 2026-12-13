"""EPA radon zones by county: a sample of EPA's own table (radon-zones-202406.json) and the
recorded Census county answer for the Prescott point."""

import json

import httpx
import respx

from app.adapters import loadprofile, radon
from tests.conftest import LAT, LON, fixture_json

SAMPLE = fixture_json("epa_radon_zones_sample.json")


@respx.mock
async def test_the_countys_zone_with_its_meaning(client, settings):
    epa = respx.get(radon.URL).respond(json=SAMPLE)
    respx.get(loadprofile.COUNTIES).respond(json=fixture_json("census_county_yavapai.json"))
    r = await radon.fetch(client, LAT, LON, settings)
    assert (r.value.zone, r.value.county, r.value.state) == (2, "Yavapai County", "AZ")
    assert "2 to 4 pCi/L" in r.note and "test every home" in r.note
    # The table is kept: the next site doesn't download it again.
    await radon.fetch(client, LAT, LON, settings)
    assert epa.call_count == 1 and (settings.data_dir / "radon_zones.json").exists()


def test_cities_and_counties_match_their_own_rows():
    rows = SAMPLE["data"]
    city = {"STATE": "51", "BASENAME": "Alexandria", "NAME": "Alexandria city"}
    assert radon.zone_for(rows, city)["Zone"] == "3"
    gallatin = {"STATE": "30", "BASENAME": "Gallatin", "NAME": "Gallatin County"}
    assert radon.zone_for(rows, gallatin)["Zone"] == "1"
    assert radon.zone_for(rows, {"STATE": "99", "BASENAME": "X", "NAME": "X"}) is None


@respx.mock
async def test_unknown_outside_a_county_or_the_table(client, settings):
    respx.get(radon.URL).respond(json=SAMPLE)
    route = respx.get(loadprofile.COUNTIES)
    route.respond(json={"result": {"geographies": {"Counties": []}}})
    assert (await radon.fetch(client, LAT, LON, settings)).value is None
    other = json.loads(json.dumps(fixture_json("census_county_yavapai.json")))
    other["result"]["geographies"]["Counties"][0].update(BASENAME="Mohave", NAME="Mohave County")
    route.respond(json=other)
    r = await radon.fetch(client, LAT, LON, settings)
    assert r.value is None and "no zone for Mohave County" in r.note
    route.mock(side_effect=httpx.ConnectError("down"))
    try:
        await radon.fetch(client, LAT, LON, settings)
        raise AssertionError("expected the outage to raise")
    except httpx.HTTPError:
        pass
