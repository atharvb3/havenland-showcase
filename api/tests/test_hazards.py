"""Hazards adapter (FEMA flood zone + USFS wildfire), with recorded responses."""

import re

import httpx
import pytest
import respx

from app.adapters import hazards
from app.adapters.base import AdapterError, Uncacheable
from tests.conftest import LAT, LON, fixture_json

FIRE = re.compile(r"imagery\.geoplatform\.gov/.*/(\w+)/ImageServer/identify")


def mock_fire(router, values=None):
    files = {
        hazards.WHP: "wrc_whp.json",
        hazards.BP: "wrc_bp.json",
        hazards.FLEP4: "wrc_flep4.json",
    }

    def answer(request):
        name = FIRE.search(str(request.url)).group(1)
        if values is not None:
            return httpx.Response(200, json={"name": "Pixel", "value": values[name]})
        return httpx.Response(200, json=fixture_json(files[name]))

    router.get(url__regex=FIRE.pattern).mock(side_effect=answer)


@respx.mock
async def test_minimal_flood_hazard_and_wildfire_values(client, settings):
    respx.get(hazards.NFHL).respond(json=fixture_json("fema_nfhl_x.json"))
    mock_fire(respx)
    result = await hazards.fetch(client, LAT, LON, settings)
    v = result.value
    assert v["flood_zone"] == "X" and v["in_sfha"] is False
    assert v["flood_zone_subtype"] == "Area of minimal flood hazard"
    assert v["base_flood_elevation"] is None
    # Recorded at the Granite Dells test point: WHP 139, BP 24/10,000, FLEP4 517/1,000.
    assert v["wildfire_hazard_index"] == 139
    assert v["burn_probability"] == pytest.approx(0.0024)
    assert v["flame_over_4ft_probability"] == pytest.approx(0.517)
    assert "FEMA" in result.source and "Forest Service" in result.source


@respx.mock
async def test_special_flood_hazard_area_with_base_flood_elevation(client, settings):
    respx.get(hazards.NFHL).respond(json=fixture_json("fema_nfhl_ae.json"))
    mock_fire(respx, {hazards.WHP: "NoData", hazards.BP: "NoData", hazards.FLEP4: "NoData"})
    result = await hazards.fetch(client, 25.79, -80.13, settings)
    v = result.value
    assert (v["flood_zone"], v["in_sfha"]) == ("AE", True)
    assert v["base_flood_elevation"] == 8.0
    assert (v["base_flood_elevation_unit"], v["base_flood_datum"]) == ("ft", "NGVD29")
    assert v["burn_probability"] is None
    assert "No wildfire data" in result.note


@respx.mock
async def test_nothing_anywhere_is_missing_with_a_reason(client, settings):
    respx.get(hazards.NFHL).respond(json=fixture_json("fema_nfhl_none.json"))
    mock_fire(respx, {hazards.WHP: "NoData", hazards.BP: "NoData", hazards.FLEP4: "NoData"})
    result = await hazards.fetch(client, 0, -170, settings)
    assert result.value is None
    assert "No FEMA flood map" in result.note and "No wildfire data" in result.note


@respx.mock
async def test_one_source_down_is_shown_but_not_cached(client, settings):
    respx.get(hazards.NFHL).respond(503, text="Service Unavailable")
    mock_fire(respx)
    result = await hazards.fetch(client, LAT, LON, settings)
    assert isinstance(result, Uncacheable)
    assert result.result.value["wildfire_hazard_index"] == 139
    assert "Flood maps unavailable" in result.result.note


@respx.mock
async def test_a_timeout_names_itself_in_the_note(client, settings):
    # httpx timeouts have an empty message; the note once read "Flood maps unavailable ()".
    respx.get(hazards.NFHL).mock(side_effect=httpx.ReadTimeout(""))
    mock_fire(respx)
    result = await hazards.fetch(client, LAT, LON, settings)
    assert "Flood maps unavailable (ReadTimeout)" in result.result.note


@respx.mock
async def test_both_down_is_an_error(client, settings):
    respx.get(hazards.NFHL).mock(side_effect=httpx.ConnectError("down"))
    respx.get(url__regex=FIRE.pattern).respond(500)
    with pytest.raises(AdapterError, match="both failed"):
        await hazards.fetch(client, LAT, LON, settings)


@respx.mock
async def test_arcgis_error_body_is_an_error(client, settings):
    respx.get(hazards.NFHL).respond(json={"error": {"code": 400, "message": "Invalid query"}})
    mock_fire(respx)
    result = await hazards.fetch(client, LAT, LON, settings)
    assert isinstance(result, Uncacheable) and "Invalid query" in result.result.note


@respx.mock
async def test_an_empty_flood_answer_is_shown_but_not_kept(client, settings):
    # FEMA once answered nothing for a Tennessee point it maps as zone X minutes later.
    respx.get(hazards.NFHL).respond(json=fixture_json("fema_nfhl_none.json"))
    mock_fire(respx, {hazards.WHP: "120", hazards.BP: "15", hazards.FLEP4: "200"})
    result = await hazards.fetch(client, 35.8, -87.4, settings)
    assert isinstance(result, Uncacheable)
    assert result.result.value["flood_zone"] is None and "No FEMA flood map" in result.result.note


@respx.mock
async def test_a_slow_flood_map_is_asked_twice(client, settings):
    route = respx.get(hazards.NFHL).mock(
        side_effect=[
            httpx.ReadTimeout(""),
            httpx.Response(200, json=fixture_json("fema_nfhl_x.json")),
        ]
    )
    mock_fire(respx)
    result = await hazards.fetch(client, LAT, LON, settings)
    assert route.call_count == 2 and result.value["flood_zone"] == "X"
