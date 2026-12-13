"""Seismic design values (USGS ASCE 7-22 web service), with a recorded response."""

import httpx
import pytest
import respx

from app.adapters import seismic
from app.adapters.base import AdapterError
from tests.conftest import LAT, LON, fixture_json


@respx.mock
async def test_design_values_for_homes_on_untested_soil(client, settings):
    route = respx.get(seismic.URL).respond(json=fixture_json("usgs_seismic_asce722.json"))
    result = await seismic.fetch(client, LAT, LON, settings)
    s = result.value
    assert (s.sds, s.sd1, s.ss, s.s1, s.pgam, s.sdc) == (0.32, 0.17, 0.34, 0.092, 0.19, "C")
    assert (s.risk_category, s.site_class) == ("II", "default")
    params = route.calls[0].request.url.params
    assert params["riskCategory"] == "II" and params["siteClass"] == "Default"
    assert params["latitude"] == f"{LAT:.5f}"
    assert "default site class" in result.note and "engineer" in result.note


@respx.mock
async def test_follows_the_services_redirect(client, settings):
    moved = "https://earthquake.usgs.gov/ws/building-codes/asce7-22/calculate"
    respx.get(seismic.URL).respond(301, headers={"Location": moved})
    respx.get(moved).respond(json=fixture_json("usgs_seismic_asce722.json"))
    result = await seismic.fetch(client, LAT, LON, settings)
    assert result.value.sdc == "C"


@respx.mock
async def test_outside_the_maps_says_so(client, settings):
    body = fixture_json("usgs_seismic_asce722.json")
    body["response"]["data"] = {"sds": None, "sdc": None}
    respx.get(seismic.URL).respond(json=body)
    result = await seismic.fetch(client, 51.5, -0.1, settings)
    assert result.value is None and "outside" in result.note


@respx.mock
async def test_abroad_out_of_bounds_is_an_answer_not_an_outage(client, settings):
    # Recorded at a French site, 2026-10-27: status "error", "Location [...] out of bounds".
    respx.get(seismic.URL).respond(json=fixture_json("usgs_seismic_out_of_bounds.json"))
    result = await seismic.fetch(client, 45.62, 1.73, settings)
    assert result.value is None and "outside" in result.note


@respx.mock
async def test_an_error_status_raises(client, settings):
    respx.get(seismic.URL).respond(json={"request": {"status": "error"}, "response": "bad"})
    with pytest.raises(AdapterError):
        await seismic.fetch(client, LAT, LON, settings)
    respx.get(seismic.URL).mock(return_value=httpx.Response(503))
    with pytest.raises(AdapterError):
        await seismic.fetch(client, LAT, LON, settings)
