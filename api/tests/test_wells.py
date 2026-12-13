"""Wells nearby: drillers' reports from the state registries (recorded answers, asked for a fixed
field list), water wells only, missing values left out, and the stats honest about how few."""

import httpx
import pytest
import respx

from app import wells, zoning
from tests.conftest import fixture_json

EMPTY = {"features": []}


def mock(router, state: str, fixture: str, county: str, *, within_mile=True):
    router.get(zoning.COUNTIES).respond(json=fixture_json(f"wells_county_{county}.json"))
    reg = next(r for r in wells.REGISTRIES.values() if r.state == state)
    asked: list[httpx.Request] = []

    def reply(request: httpx.Request):
        asked.append(request)
        miles = float(request.url.params["distance"]) / wells.MILE_M
        if not within_mile and miles < 2.9:
            return httpx.Response(200, json=EMPTY)
        return httpx.Response(200, json=fixture_json(fixture))

    router.get(reg.url).mock(side_effect=reply)
    return reg, asked


async def test_arizona_wells_near_prescott(client, tmp_path):
    with respx.mock as router:
        reg, asked = mock(router, "AZ", "wells_az.json", "az")
        r = await wells.wells_nearby(client, tmp_path, 34.6822, -112.5306)
    # Only the fields asked for, and none of them names an owner.
    fields = asked[0].url.params["outFields"]
    assert "OWNER" not in fields and "ADDRESS" not in fields
    assert (r.status, r.state, r.radius_miles) == ("ok", "AZ", 1)
    recorded = fixture_json("wells_az.json")["features"]
    live = [f for f in recorded if not f["attributes"].get("WELL_CANCELLED")]
    assert len(live) < len(recorded) and r.count == len(live)  # cancelled wells are left out
    d = r.depth_ft
    assert d.n > 3 and d.low <= d.median <= d.high and d.min <= d.low and d.high <= d.max
    assert r.years[0] <= r.years[1] <= r.years[2]
    assert r.nearest == sorted(r.nearest, key=lambda w: w.miles) and len(r.nearest) == wells.NEAREST
    assert r.nearest[0].id.startswith("55-")
    assert any("parcel of up to 10 acres" in n for n in r.notes)
    # Cached for a week.
    again = await wells.wells_nearby(client, tmp_path, 34.6822, -112.5306)
    assert again.count == r.count


async def test_widens_the_search_and_says_so(client, tmp_path):
    with respx.mock as router:
        _, asked = mock(router, "MO", "wells_mo.json", "mo", within_mile=False)
        r = await wells.wells_nearby(client, tmp_path, 37.0, -92.5)
    assert r.radius_miles == 3 and len(asked) == 2
    assert any("looked out to 3 miles" in n for n in r.notes)
    assert r.yield_gpm.median is not None


async def test_montana_yield_is_unknown_not_zero(client, tmp_path):
    with respx.mock as router:
        mock(router, "MT", "wells_mt.json", "mt")
        r = await wells.wells_nearby(client, tmp_path, 46.0457, -111.3976)
    assert r.yield_gpm.n == 0 and r.yield_gpm.median is None
    assert any("yield unknown" in n for n in r.notes)
    assert r.nearest[0].log_url.startswith("https://mbmggwic.mtech.edu/")


def test_cancelled_wells_and_missing_values_are_left_out():
    az = wells.REGISTRIES["04"].read
    assert az({"WELL_CANCELLED": "Y", "WELL_DEPTH": 300}) is None
    w = az({"WELL_DEPTH": 0, "WATER_LEVEL": -9999, "PUMPRATE": 9999, "REGISTRY_ID": "1"})
    assert (w.depth_ft, w.water_ft, w.yield_gpm) == (None, None, None)


@pytest.mark.parametrize(
    "values, median, listed",
    [
        ([], None, None),
        ([300.0, 120.0], None, [120.0, 300.0]),
        ([100.0, 200.0, 300.0, 400.0], 250.0, None),
    ],
)
def test_stats_list_too_few_values(values, median, listed):
    s = wells.stat(values)
    assert s.median == median and s.values == listed and s.n == len(values)


async def test_states_not_connected_say_so(client, tmp_path):
    with respx.mock as router:
        router.get(zoning.COUNTIES).respond(json=fixture_json("zoning_county_baxter.json"))
        r = await wells.wells_nearby(client, tmp_path, 36.3747, -92.4184)
    assert r.status == "unknown" and "doesn't read this state's well logs" in r.notes[0]


def test_a_well_drilled_before_1970_keeps_its_year():
    # fromtimestamp can't take negative times on Windows; the year must still be read.
    assert wells._year(-1491152400000) == 1922
