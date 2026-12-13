"""Groundwater adapter (USGS Water Data), with recorded responses near Prescott, AZ."""

import httpx
import pytest
import respx

from app.adapters import groundwater
from app.adapters.base import AdapterError
from tests.conftest import fixture_json

LAT, LON = 34.5905, -112.4235  # the recordings' centre (Granite Dells)


def empty():
    return {"type": "FeatureCollection", "features": []}


@respx.mock
async def test_nearest_wells_sorted_with_dates_and_depths(client, settings):
    levels = respx.get(groundwater.LEVELS).respond(json=fixture_json("usgs_gw_levels.json"))
    respx.get(groundwater.WELLS).respond(json=fixture_json("usgs_gw_wells.json"))
    result = await groundwater.fetch(client, LAT, LON, settings)
    v = result.value
    assert levels.calls[0].request.url.params["parameter_code"] == "72019"
    assert v["radius_km"] == 10 and v["wells_with_levels"] == 12
    near = v["nearest"]
    assert len(near) == 5
    assert [w["distance_km"] for w in near] == sorted(w["distance_km"] for w in near)
    first = near[0]
    assert first["id"] == "USGS-343522112255101"
    assert first["depth_to_water_ft"] == 52.8 and first["measured"] == "1982-03-04"
    assert first["distance_km"] == pytest.approx(0.75, abs=0.02)
    assert first["lat"] is not None and first["lon"] is not None
    assert result.unit == "ft"
    assert "go back to 1982" in result.note  # old readings are called out


@respx.mock
async def test_well_depth_joined_from_monitoring_locations(client, settings):
    respx.get(groundwater.LEVELS).respond(json=fixture_json("usgs_gw_levels.json"))
    wells = fixture_json("usgs_gw_wells.json")
    nearest = "USGS-343522112255101"
    for w in wells["features"]:
        if w["id"] == nearest:
            w["properties"]["well_constructed_depth"] = 321.0
    respx.get(groundwater.WELLS).respond(json=wells)
    v = (await groundwater.fetch(client, LAT, LON, settings)).value
    assert v["nearest"][0]["id"] == nearest
    assert v["nearest"][0]["well_depth_ft"] == 321.0


@respx.mock
async def test_recent_reading_is_picked_out(client, settings):
    data = fixture_json("usgs_gw_levels.json")
    # Make the 3rd-nearest reading recent.
    data["features"].sort(
        key=lambda f: groundwater._km(LAT, LON, *reversed(f["geometry"]["coordinates"]))
    )
    data["features"][2]["properties"]["time"] = "2024-05-01T10:00:00+00:00"
    respx.get(groundwater.LEVELS).respond(json=data)
    respx.get(groundwater.WELLS).respond(json=empty())
    v = (await groundwater.fetch(client, LAT, LON, settings)).value
    assert v["nearest_recent"]["measured"] == "2024-05-01"
    assert v["nearest_recent"]["id"] == v["nearest"][2]["id"]


@respx.mock
async def test_widens_once_then_reports_none(client, settings):
    levels = respx.get(groundwater.LEVELS).respond(json=empty())
    respx.get(groundwater.WELLS).respond(json=empty())
    result = await groundwater.fetch(client, 0.0, -170.0, settings)
    assert levels.call_count == 2  # ±10 km, then ±25 km
    assert result.value is None and "25 km" in result.note


@respx.mock
async def test_non_feet_and_broken_readings_are_skipped(client, settings):
    data = fixture_json("usgs_gw_levels.json")
    data["features"][0]["properties"]["unit_of_measure"] = "m"
    data["features"][1]["properties"]["value"] = None
    respx.get(groundwater.LEVELS).respond(json=data)
    respx.get(groundwater.WELLS).respond(json=empty())
    v = (await groundwater.fetch(client, LAT, LON, settings)).value
    assert v["wells_with_levels"] == 10


@respx.mock
async def test_service_errors_raise(client, settings):
    respx.get(groundwater.LEVELS).respond(503, text="busy")
    respx.get(groundwater.WELLS).respond(json=empty())
    with pytest.raises(AdapterError, match="503"):
        await groundwater.fetch(client, LAT, LON, settings)
    respx.get(groundwater.LEVELS).mock(side_effect=httpx.ConnectError("down"))
    with pytest.raises(httpx.ConnectError):
        await groundwater.fetch(client, LAT, LON, settings)
