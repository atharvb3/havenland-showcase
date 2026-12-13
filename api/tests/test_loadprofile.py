"""Hourly load profiles (NREL End-Use Load Profiles) and hourly PVWatts, with mocked answers."""

import re

import pytest
import respx

from app.adapters import loadprofile, pvwatts_hourly
from app.adapters.base import AdapterError
from tests.conftest import LAT, LON, fixture_json

OEDI = re.compile(
    r"oedi-data-lake\.s3\.amazonaws\.com/.*/state=AZ/g0400250-single-family_detached\.csv"
)
HEAD = [
    "in.county", "in.geometry_building_type_recs", "timestamp", "models_used", "units_represented",
    loadprofile.col("cooling"), loadprofile.col("fans_heating"), loadprofile.col("heating"),
    loadprofile.col("total"),
]  # fmt: skip


def county_csv(rows: int = 35040, units: float = 1000.0) -> str:
    """A county file: every 15 minutes, 1000 homes use 250 kWh in total (0.25 each), of which
    heating 40 + fans 10 and cooling 20."""
    lines = [",".join(HEAD)]
    for i in range(rows):
        lines.append(f"G0400250,Single-Family Detached,ts{i},300,{units},20,10,40,250")
    return "\n".join(lines) + "\n"


def mock_county(router):
    router.get(loadprofile.COUNTIES).respond(json=fixture_json("census_county_yavapai.json"))


@respx.mock
async def test_a_county_file_becomes_one_homes_hours(client, settings):
    mock_county(respx)
    route = respx.get(url__regex=OEDI.pattern).respond(text=county_csv())
    r = await loadprofile.fetch(client, LAT, LON, settings)
    v = r.value
    assert (v.county, v.gisjoin, v.tz, v.homes, v.models) == (
        "Yavapai County, AZ",
        "G0400250",
        -5,
        1000,
        300,
    )
    assert len(v.total) == 8760
    # Four 15-minute steps of 0.25 kWh per home make an hour of 1 kWh.
    assert v.total[0] == pytest.approx(1.0) and v.total[-1] == pytest.approx(1.0)
    assert v.heating[100] == pytest.approx(0.2) and v.cooling[100] == pytest.approx(0.08)
    assert "doi:10.25984/1876417" in r.note and "CC BY 4.0" in r.source
    assert route.call_count == 1
    # The county's hours are kept on disk: the next site in the county doesn't download.
    again = await loadprofile.fetch(client, LAT, LON, settings)
    assert route.call_count == 1 and again.value.total == v.total


@respx.mock
async def test_a_short_file_is_an_error_and_isnt_kept(client, settings):
    mock_county(respx)
    respx.get(url__regex=OEDI.pattern).respond(text=county_csv(rows=1000))
    with pytest.raises(AdapterError, match="1000 rows"):
        await loadprofile.fetch(client, LAT, LON, settings)
    assert not (settings.data_dir / "loadprofiles").exists()


@respx.mock
async def test_outside_a_covered_county_is_unknown_with_a_reason(client, settings):
    respx.get(loadprofile.COUNTIES).respond(json={"result": {"geographies": {"Counties": []}}})
    assert (await loadprofile.fetch(client, 0, -170, settings)).note == "No US county at this point"
    alaska = {
        "result": {
            "geographies": {"Counties": [{"STATE": "02", "COUNTY": "020", "NAME": "Anchorage"}]}
        }
    }
    respx.get(loadprofile.COUNTIES).respond(json=alaska)
    assert "contiguous US" in (await loadprofile.fetch(client, 61.2, -149.9, settings)).note


@respx.mock
async def test_a_county_without_a_file_says_so(client, settings):
    mock_county(respx)
    respx.get(url__regex=OEDI.pattern).respond(404)
    r = await loadprofile.fetch(client, LAT, LON, settings)
    assert r.value is None and "No single-family profile for Yavapai County, AZ" in r.note


@respx.mock
async def test_pvwatts_hourly_per_kw_in_local_standard_time(client, settings):
    ac = [0.0] * 8760
    ac[12] = 683.0  # watts AC at noon on Jan 1 for 1 kW DC
    ac[13] = -1.2  # inverter night draw reads as zero
    body = {
        "errors": [],
        "outputs": {"ac": ac},
        "station_info": {"tz": -7.0, "weather_data_source": "NSRDB"},
    }
    route = respx.get(url__regex=r"/api/pvwatts/v8\.json").respond(json=body)
    r = await pvwatts_hourly.fetch(client, LAT, LON, settings)
    assert (
        r.value.tz == -7
        and r.value.kwh_per_kw[12] == pytest.approx(0.683)
        and r.value.kwh_per_kw[13] == 0
    )
    assert route.calls[0].request.url.params["timeframe"] == "hourly"
    assert route.calls[0].request.url.params["system_capacity"] == "1"


@respx.mock
async def test_pvwatts_hourly_incomplete_is_an_error(client, settings):
    respx.get(url__regex=r"/api/pvwatts/v8\.json").respond(
        json={"outputs": {"ac": [1.0] * 10}, "station_info": {"tz": -7}}
    )
    with pytest.raises(AdapterError, match="incomplete"):
        await pvwatts_hourly.fetch(client, LAT, LON, settings)


def test_offgrid_endpoint_returns_both_with_their_sources(settings):
    from fastapi.testclient import TestClient

    from app.main import create_app

    ac = [500.0 if 10 <= h % 24 <= 14 else 0.0 for h in range(8760)]
    with respx.mock(assert_all_called=False) as router:
        mock_county(router)
        router.get(url__regex=OEDI.pattern).respond(text=county_csv())
        router.get(url__regex=r"/api/pvwatts/v8\.json").respond(
            json={"errors": [], "outputs": {"ac": ac}, "station_info": {"tz": -7}}
        )
        with TestClient(create_app(settings)) as api:
            site = api.post("/sites", json={"name": "t", "lat": LAT, "lon": LON}).json()
            body = api.get(f"/sites/{site['id']}/offgrid").json()
    assert body["solar"]["value"]["tz"] == -7 and len(body["solar"]["value"]["kwh_per_kw"]) == 8760
    assert body["load"]["value"]["county"] == "Yavapai County, AZ"
    assert (
        "PVWatts" in body["solar"]["source"] and "End-Use Load Profiles" in body["load"]["source"]
    )


def test_typical_year_weather_for_cooling(settings):
    from fastapi.testclient import TestClient

    from app.main import create_app

    tamb = [20.0 + 12 * (h % 24 == 15) for h in range(8760)]  # 32 °C every 3 pm
    dn = [800.0 if 9 <= h % 24 <= 16 else -1.0 for h in range(8760)]
    df = [100.0 if 9 <= h % 24 <= 16 else 0.0 for h in range(8760)]
    body = {
        "errors": [],
        "outputs": {"ac": [0.0] * 8760, "tamb": tamb, "dn": dn, "df": df},
        "station_info": {"tz": -7.0, "lat": 34.69, "lon": -112.53, "elev": 1524,
                         "weather_data_source": "NSRDB PSM V3 GOES tmy-2020"},
    }  # fmt: skip
    with respx.mock(assert_all_called=False) as router:
        route = router.get(url__regex=r"/api/pvwatts/v8\.json").respond(json=body)
        with TestClient(create_app(settings)) as c:
            sid = c.post("/sites", json={"name": "W", "lat": LAT, "lon": LON}).json()["id"]
            r = c.get(f"/sites/{sid}/weather").json()
            assert c.get(f"/sites/{sid}/weather").json() == r  # cached
    assert route.call_count == 1
    v = r["value"]
    assert v["tz"] == -7 and max(v["tamb_c"]) == 32 and v["tamb_c"][15] == 32
    assert v["dni_wm2"][12] == 800 and v["dni_wm2"][0] == 0  # night noise reads as zero
    assert v["dhi_wm2"][12] == 100
    assert r["source"].startswith("NREL PVWatts") and "1524 m" in r["note"]


@respx.mock
async def test_weather_missing_series_is_an_error(client, settings):
    from app.adapters import pvwatts_weather

    respx.get(url__regex=r"/api/pvwatts/v8\.json").respond(
        json={"outputs": {"tamb": [1.0] * 8760}, "station_info": {"tz": -7}}
    )
    with pytest.raises(AdapterError, match="incomplete"):
        await pvwatts_weather.fetch(client, LAT, LON, settings)
