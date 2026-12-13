"""Each data adapter against a recorded response (tests/fixtures), with every HTTP call mocked."""

import asyncio
import dataclasses

import httpx
import numpy as np
import pytest
import respx

from app.adapters import openmeteo, opentopo, pvwatts, ssurgo, usgs
from app.adapters.base import AdapterError, Uncacheable
from tests.conftest import LAT, LON, fixture_json

# USGS EPQS

TILES = r"elevation-tiles-prod/terrarium/"


@respx.mock
async def test_usgs_elevation(client, settings):
    respx.get(usgs.URL).respond(json=fixture_json("usgs_epqs.json"))
    result = await usgs.fetch(client, LAT, LON, settings)
    assert result.value == 1517.2
    assert result.unit == "m"
    assert result.source == usgs.SOURCE
    assert result.retrieved_at


@respx.mock
async def test_usgs_no_data_outside_us(client, settings):
    respx.get(usgs.URL).respond(json={"value": -1000000, "resolution": 0})
    result = await usgs.fetch(client, 51.5, -0.1, settings)
    assert result.value is None
    assert "US only" in result.note


@respx.mock
async def test_usgs_failure_falls_back_to_copernicus_uncached(client, settings):
    respx.get(usgs.URL).respond(text="<html>maintenance</html>")
    respx.get(url__regex=TILES).respond(503)
    respx.get(usgs.OM_ELEVATION).respond(json={"elevation": [1514.0]})
    result = await usgs.fetch(client, LAT, LON, settings)
    assert isinstance(result, Uncacheable)
    assert result.result.value == 1514.0
    assert result.result.source == usgs.SOURCE_FALLBACK
    assert "retry USGS" in result.result.note


@respx.mock
async def test_usgs_slow_falls_back(client, settings, monkeypatch):
    monkeypatch.setattr(usgs, "EPQS_BUDGET_S", 0.05)

    async def slow(_request):
        await asyncio.sleep(1)
        return httpx.Response(200, json=fixture_json("usgs_epqs.json"))

    respx.get(usgs.URL).mock(side_effect=slow)
    respx.get(url__regex=TILES).respond(503)
    respx.get(usgs.OM_ELEVATION).respond(json={"elevation": [1514.0]})
    result = await usgs.fetch(client, LAT, LON, settings)
    assert "didn't answer" in result.result.note


@respx.mock
async def test_usgs_and_fallback_both_down_is_an_error(client, settings):
    respx.get(usgs.URL).respond(503)
    respx.get(url__regex=TILES).respond(503)
    respx.get(usgs.OM_ELEVATION).respond(503)
    with pytest.raises(AdapterError):
        await usgs.fetch(client, LAT, LON, settings)


def terrarium_png(height_at) -> bytes:
    """A terrarium tile whose pixel (i, j) holds height_at(i, j) metres."""
    import io

    from PIL import Image

    img = Image.new("RGB", (256, 256))
    for j in range(256):
        for i in range(256):
            v = height_at(i, j) + 32768
            img.putpixel((i, j), (int(v // 256), int(v % 256), int((v % 1) * 256)))
    buf = io.BytesIO()
    img.save(buf, "PNG")
    return buf.getvalue()


@respx.mock
async def test_usgs_down_reads_3dep_from_the_terrain_tiles(client, settings):
    respx.get(usgs.URL).respond(503)
    # Heights rising 1 m a pixel eastward from 1500 m: the point reads between its pixels.
    route = respx.get(url__regex=TILES).respond(
        content=terrarium_png(lambda i, j: 1500 + i), headers={"content-type": "image/png"}
    )
    result = await usgs.fetch(client, LAT, LON, settings)
    assert isinstance(result, Uncacheable) and result.result.source == usgs.SOURCE_TILES
    n = 2**usgs.TILE_ZOOM
    px = ((LON + 180) / 360 * n % 1) * 256 - 0.5
    assert result.result.value == pytest.approx(1500 + px, abs=0.06)
    assert f"/terrarium/{usgs.TILE_ZOOM}/" in str(route.calls[0].request.url)
    assert "about 10 m" in result.result.note
    assert usgs.terrarium((128, 0, 0)) == 0.0


# USDA SSURGO


@respx.mock
async def test_ssurgo_components(client, settings):
    route = respx.post(ssurgo.URL).respond(json=fixture_json("ssurgo_sda.json"))
    result = await ssurgo.fetch(client, LAT, LON, settings)
    first = result.value[0]
    assert first.map_unit == "Lonti complex, 2 to 30 percent slopes"
    assert first.component == "Lonti"
    assert first.drainage == "Well drained"
    assert first.farmland_class == "Not prime farmland"
    assert first.hydrologic_group == "C"
    assert first.pct_of_map_unit == 60
    assert first.septic_rating == "Very limited"
    assert "point(-112.310000 34.620000)" in route.calls[0].request.content.decode()


@respx.mock
async def test_ssurgo_no_survey(client, settings):
    respx.post(ssurgo.URL).respond(json={})
    result = await ssurgo.fetch(client, LAT, LON, settings)
    assert result.value is None
    assert "No SSURGO" in result.note


# NREL PVWatts

PVWATTS_URL = "https://developer.nlr.gov/api/pvwatts/v8.json"


@respx.mock
async def test_pvwatts_yield(client, settings):
    route = respx.get(PVWATTS_URL).respond(json=fixture_json("pvwatts_v8.json"))
    result = await pvwatts.fetch(client, LAT, LON, settings)
    raw = fixture_json("pvwatts_v8.json")["outputs"]
    assert result.value.annual_kwh == round(raw["ac_annual"])
    assert len(result.value.monthly_kwh) == 12
    assert result.value.capacity_factor == round(raw["capacity_factor"], 1)
    assert route.calls[0].request.url.params["api_key"] == "DEMO_KEY"
    assert route.calls[0].request.url.params["system_capacity"] == "10"


@respx.mock
async def test_pvwatts_custom_kw_and_key(client, settings):
    keyed = dataclasses.replace(settings, nrel_api_key="abc123")
    route = respx.get(PVWATTS_URL).respond(json=fixture_json("pvwatts_v8.json"))
    result = await pvwatts.fetch(client, LAT, LON, keyed, kw=12)
    assert result.value.system_kw == 12
    assert route.calls[0].request.url.params["api_key"] == "abc123"
    assert route.calls[0].request.url.params["system_capacity"] == "12"


@respx.mock
async def test_pvwatts_demo_key_rate_limit(client, settings):
    respx.get(PVWATTS_URL).respond(429, text="OVER_RATE_LIMIT")
    with pytest.raises(AdapterError, match="NREL_API_KEY"):
        await pvwatts.fetch(client, LAT, LON, settings)


@respx.mock
async def test_pvwatts_reports_upstream_errors_as_missing(client, settings):
    respx.get(PVWATTS_URL).respond(json={"errors": ["No weather data near this location"]})
    result = await pvwatts.fetch(client, LAT, LON, settings)
    assert result.value is None
    assert "No weather data" in result.note


# Open-Meteo climate


@respx.mock
async def test_openmeteo_climate_normals(client, settings):
    raw = fixture_json("openmeteo_archive.json")
    route = respx.get(openmeteo.URL).respond(json=raw)
    result = await openmeteo.fetch(client, LAT, LON, settings)

    daily = raw["daily"]
    tmin = np.array(daily["temperature_2m_min"], dtype=float)
    years = len(tmin) / 365.25
    assert result.value.tmin_c == round(float(np.mean(tmin)), 1)
    assert result.value.tmax_c == round(float(np.mean(daily["temperature_2m_max"])), 1)
    assert result.value.frost_days_yr == round(float((tmin < 0).sum()) / years, 1)
    assert 200 < result.value.precip_mm_yr < 800  # semi-arid Prescott
    assert "CC BY 4.0" in result.note
    # Requests snap to the 0.1° grid so nearby clicks share a cache entry.
    assert route.calls[0].request.url.params["latitude"] == "34.6"
    assert route.calls[0].request.url.params["longitude"] == "-112.3"


def test_openmeteo_period_is_last_ten_full_years():
    from datetime import date

    assert openmeteo.period(date(2026, 10, 8)) == (2016, 2025)


@respx.mock
async def test_openmeteo_rate_limit(client, settings):
    respx.get(openmeteo.URL).respond(429, json={"error": True, "reason": "Too many requests"})
    with pytest.raises(AdapterError, match="rate limit"):
        await openmeteo.fetch(client, LAT, LON, settings)


# Slope (OpenTopography / Open-Meteo elevation)


def test_slope_of_a_known_plane():
    # A 10% grade rising to the east: atan(0.1) = 5.71°.
    x = np.arange(20) * 10.0
    z = np.tile(x * 0.1, (20, 1))
    stats = opentopo.slope_stats(z, 10, 10)
    assert stats.mean_deg == pytest.approx(5.7, abs=0.05)
    assert stats.max_deg == pytest.approx(5.7, abs=0.05)
    assert stats.pct_under_8deg == 100


def test_slope_ignores_nodata():
    z = np.full((5, 5), 100.0)
    z[0, 0] = np.nan
    assert opentopo.slope_stats(z, 10, 10).max_deg == 0


def test_parse_aaigrid_with_dx_dy_and_nodata():
    raw = (
        b"ncols 3\nnrows 3\nxllcorner -112.31\nyllcorner 34.62\n"
        b"dx 0.0001\ndy 0.00009\nNODATA_value -999999\n"
        b"1 2 3\n4 5 6\n7 8 -999999\n"
    )
    z, cx, cy = opentopo.parse_aaigrid(raw)
    assert z.shape == (3, 3)
    assert (cx, cy) == (0.0001, 0.00009)
    assert np.isnan(z[2, 2])


@respx.mock
async def test_coarse_slope_without_key(client, settings):
    respx.get(opentopo.OM_ELEVATION).respond(json=fixture_json("openmeteo_elevation_grid.json"))
    result = await opentopo.fetch(client, LAT, LON, settings)
    assert result.source == opentopo.SOURCE_COARSE
    assert 0 <= result.value.mean_deg <= result.value.max_deg < 45
    assert "OPENTOPO_API_KEY" in result.note


def _synthetic_grid(grade: float) -> str:
    # OpenTopography isn't recorded (no key yet): a synthetic grid in its AAIGrid format.
    n, cell = 12, 0.0000925925926  # 1/3 arc-second
    row = " ".join(f"{1500 + grade * c * 8.5:.2f}" for c in range(n))  # rises to the east
    rows = [row] * n
    header = f"ncols {n}\nnrows {n}\nxllcorner -112.313\nyllcorner 34.617\ncellsize {cell}\n"
    return header + "NODATA_value -999999\n" + "\n".join(rows) + "\n"


@respx.mock
async def test_opentopo_usgs_10m(client, settings):
    keyed = dataclasses.replace(settings, opentopo_api_key="k")
    route = respx.get(opentopo.OT_USGS).respond(text=_synthetic_grid(0.2))
    result = await opentopo.fetch(client, LAT, LON, keyed)
    assert result.source == opentopo.SOURCE_USGS
    assert route.calls[0].request.url.params["datasetName"] == "USGS10m"
    assert result.value.mean_deg == pytest.approx(11.3, abs=0.3)  # atan(0.2)


@respx.mock
async def test_opentopo_falls_back_to_cop30_outside_3dep(client, settings):
    keyed = dataclasses.replace(settings, opentopo_api_key="k")
    respx.get(opentopo.OT_USGS).respond(text="<error>No data in USGS10m for this area</error>")
    respx.get(opentopo.OT_GLOBAL).respond(text=_synthetic_grid(0.0))
    result = await opentopo.fetch(client, LAT, LON, keyed)
    assert result.source == opentopo.SOURCE_COP30
    assert result.value.max_deg == 0


@respx.mock
async def test_opentopo_bad_key_is_an_error(client, settings):
    keyed = dataclasses.replace(settings, opentopo_api_key="bad")
    respx.get(opentopo.OT_USGS).respond(401, text="<error>Not a valid API Key</error>")
    respx.get(opentopo.OT_GLOBAL).respond(401, text="<error>Not a valid API Key</error>")
    with pytest.raises(AdapterError):
        await opentopo.fetch(client, LAT, LON, keyed)


@respx.mock
async def test_http_errors_propagate(client, settings):
    respx.post(ssurgo.URL).mock(side_effect=httpx.ConnectError("offline"))
    with pytest.raises(httpx.ConnectError):
        await ssurgo.fetch(client, LAT, LON, settings)


@respx.mock
async def test_ssurgo_daily_maintenance_is_explained(client, settings):
    respx.post(ssurgo.URL).respond(
        text="<html><body><h1>Site is under daily maintenance from 12:30 AM CST to 12:45 AM CST."
        " Please try after 12:45 AM CST.</h1></body></html>"
    )
    with pytest.raises(AdapterError, match="daily maintenance window"):
        await ssurgo.fetch(client, LAT, LON, settings)


@respx.mock
async def test_openmeteo_gives_monthly_evapotranspiration_and_rain(client, settings):
    respx.get(openmeteo.URL).respond(json=fixture_json("openmeteo_archive.json"))
    c = (await openmeteo.fetch(client, LAT, LON, settings)).value
    assert len(c.et0_mm_month) == 12 and len(c.precip_mm_month) == 12
    # Semi-arid Prescott: the year's evapotranspiration is several times its rain, peaking in June.
    assert 1300 < sum(c.et0_mm_month) < 2000
    assert c.et0_mm_month.index(max(c.et0_mm_month)) in (5, 6)
    assert sum(c.precip_mm_month) == pytest.approx(c.precip_mm_yr, rel=0.02)


@respx.mock
async def test_pvwatts_on_a_roof_face(client, settings):
    route = respx.get(PVWATTS_URL).respond(json=fixture_json("pvwatts_v8.json"))
    result = await pvwatts.fetch(
        client, LAT, LON, settings, kw=3.2, tilt=30, azimuth=200, roof=True
    )
    params = route.calls[0].request.url.params
    assert (params["tilt"], params["azimuth"], params["array_type"]) == ("30", "200", "1")
    assert "flush on the roof" in result.note and "200° from north" in result.note
    # Each face is cached on its own.
    assert pvwatts.cache_params(settings, 3.2, 30, 200, True) != pvwatts.cache_params(settings, 3.2)


@respx.mock
async def test_openmeteo_air_freezing_index_from_the_recorded_decade(client, settings):
    respx.get(openmeteo.URL).respond(json=fixture_json("openmeteo_archive.json"))
    v = (await openmeteo.fetch(client, LAT, LON, settings)).value
    # 2016-2025: nine full July-June winters. Prescott's are mild, a few hundred °F-days.
    assert v.freezing_winters == 9
    assert 0 < v.freezing_index_f_days <= v.freezing_index_max_f_days < 1500


def test_freezing_index_is_the_largest_cold_run_of_a_winter():
    from datetime import date, timedelta

    days = [date(2020, 7, 1) + timedelta(d) for d in range(365)]
    times = [d.isoformat() for d in days]
    # 22 °F (−5.6 °C) for 30 days from Dec 1, a thaw week, 27 °F for 10 days; 50 °F otherwise.
    mean_f = np.full(365, 50.0)
    dec1 = (date(2020, 12, 1) - date(2020, 7, 1)).days
    mean_f[dec1 : dec1 + 30] = 22
    mean_f[dec1 + 30 : dec1 + 37] = 34
    mean_f[dec1 + 37 : dec1 + 47] = 27
    c = (mean_f - 32) * 5 / 9
    avg, worst, winters = openmeteo.freezing_index(times, c, c)
    # 300 °F-days, back up 14 in the thaw, then 50 more: the run from the peak is 300 − 14 + 50.
    assert (avg, worst, winters) == (336, 336, 1)
    assert openmeteo.freezing_index(times[:100], c[:100], c[:100]) is None


def test_an_html_error_page_is_reduced_to_its_title():
    from app.adapters.base import check

    page = "<!DOCTYPE html><html><head><title>502 Bad Gateway</title></head><body>" + "x" * 900
    res = httpx.Response(502, text=page, request=httpx.Request("GET", "https://example.org"))
    with pytest.raises(AdapterError) as err:
        check(res, "Montana Cadastral")
    assert str(err.value) == "Montana Cadastral answered HTTP 502: 502 Bad Gateway"
