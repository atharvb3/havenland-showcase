"""Climate ahead (CMRA / LOCA2), with recorded responses for the Upper Verde watershed, AZ.

The recording keeps the three decades the adapter reads from each of the 8 services
(4 variable groups x 2 scenarios); the live services return all 16 decades 1950-2100.
"""

import re

import httpx
import pytest
import respx

from app.adapters import cmra
from app.adapters.base import AdapterError
from tests.conftest import fixture_json

LAT, LON = 34.5905, -112.4235
URL = re.compile(r"LOCA2_Ensemble_(SSP\d+)_(\w+?)_1950_2100/FeatureServer/(\d)/query")


def respond(watershed=True, county=True, recorded=None):
    recorded = recorded or fixture_json("cmra_upper_verde.json")

    def handler(request: httpx.Request) -> httpx.Response:
        ssp, group, layer = URL.search(str(request.url)).groups()
        layer = int(layer)
        if (layer == cmra.WATERSHED and not watershed) or (layer == cmra.COUNTY and not county):
            return httpx.Response(200, json={"features": []})
        body = recorded[f"{group}|{ssp}"]
        if layer == cmra.COUNTY:  # same numbers, labelled as a county
            body = {
                "features": [
                    {"attributes": {**f["attributes"], "NAME": "Yavapai County", "GEOID": "04025"}}
                    for f in body["features"]
                ]
            }
        return httpx.Response(200, json=body)

    return respx.get(url__regex=r"services3\.arcgis\.com/.*LOCA2_Ensemble_").mock(
        side_effect=handler
    )


@respx.mock
async def test_watershed_decades_for_both_scenarios(client, settings):
    route = respond()
    result = await cmra.fetch(client, LAT, LON, settings)
    v = result.value
    assert (v.area, v.area_kind, v.area_id) == ("Upper Verde watershed", "watershed", "15060202")
    assert [d.decade for d in v.ssp245] == [2010, 2050, 2080] == [d.decade for d in v.ssp585]
    recent, mid, late = v.ssp245
    assert (recent.days_ge95f, mid.days_ge95f, late.days_ge95f) == (26.1, 38.4, 45.7)
    assert (recent.frost_nights, mid.frost_nights) == (123.5, 106.9)
    assert (mid.tmax_f, mid.precip_in, mid.longest_dry_days) == (73.0, 18.3, 69.8)
    assert v.ssp585[2].days_ge95f == 70.6 and v.ssp585[2].days_ge100f == 38.2
    # 8 queries (4 groups x 2 scenarios), all at the watershed layer, by point.
    assert route.call_count == 8
    params = route.calls[0].request.url.params
    assert params["geometry"] == f"{LON},{LAT}" and params["inSR"] == "4326"
    assert all("/FeatureServer/2/" in str(c.request.url) for c in route.calls)
    assert "Upper Verde watershed (HUC-8)" in result.note and "CC BY 4.0" in result.note


@respx.mock
async def test_a_point_on_a_boundary_reads_one_area_only(client, settings):
    recorded = fixture_json("cmra_upper_verde.json")
    # Every service also returns a neighbouring watershed, first, with other numbers.
    for body in recorded.values():
        other = [
            {"attributes": {**f["attributes"], "GEOID": "15060203", "NAME": "Lower Verde"}}
            for f in body["features"]
        ]
        for f in other:
            for k, v in f["attributes"].items():
                if isinstance(v, float):
                    f["attributes"][k] = v + 1000
        body["features"] = other + body["features"]
    respond(recorded=recorded)
    v = (await cmra.fetch(client, LAT, LON, settings)).value
    # The lower id (15060202, Upper Verde) everywhere; no value from the other area.
    assert v.area == "Upper Verde watershed" and v.ssp245[0].days_ge95f == 26.1
    assert all(d.tmax_f < 1000 for d in v.ssp245 + v.ssp585)


@respx.mock
async def test_falls_back_to_the_county(client, settings):
    route = respond(watershed=False)
    v = (await cmra.fetch(client, LAT, LON, settings)).value
    assert (v.area, v.area_kind) == ("Yavapai County", "county")
    assert route.call_count == 16


@respx.mock
async def test_outside_the_contiguous_us(client, settings):
    respond(watershed=False, county=False)
    result = await cmra.fetch(client, 21.3, -157.8, settings)  # Honolulu
    assert result.value is None and "contiguous US" in result.note


@respx.mock
async def test_a_missing_decade_is_none_not_a_guess(client, settings):
    recorded = fixture_json("cmra_upper_verde.json")
    hot = recorded["Hot_Days|SSP245"]["features"]
    recorded["Hot_Days|SSP245"]["features"] = [
        f for f in hot if cmra._year(f["attributes"]["Begin_Date"]) != 2080
    ]
    respond(recorded=recorded)
    late = (await cmra.fetch(client, LAT, LON, settings)).value.ssp245[2]
    assert late.days_ge95f is None and late.tmax_f == 74.1  # other groups still answer


@respx.mock
async def test_arcgis_errors_raise(client, settings):
    respx.get(url__regex=r"services3\.arcgis\.com/").respond(
        200, json={"error": {"code": 400, "message": "Invalid query"}}
    )
    with pytest.raises(AdapterError, match="unexpected answer"):
        await cmra.fetch(client, LAT, LON, settings)


def test_decade_dates_before_1970_read_on_every_os():
    # The services' rows start in 1950 (negative epoch ms); fromtimestamp fails there on Windows.
    assert cmra._year(-631152000000) == 1950
    assert cmra._year(1262304000000) == 2010
    assert cmra._year(None) is None
