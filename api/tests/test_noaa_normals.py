"""Growing season adapter (NOAA NCEI normals), with recorded responses near Prescott, AZ.

The station search recording is trimmed to the fields the adapter reads (NOAA lists every
station's ~500 data types, which the adapter ignores).
"""

import httpx
import pytest
import respx

from app.adapters import noaa_normals as noaa
from app.adapters.base import AdapterError, Uncacheable
from tests.conftest import LAT, LON, fixture_json


def is_normals(request: httpx.Request) -> bool:
    return str(request.url).startswith(noaa.DATA) and request.url.params["dataset"] == noaa.NORMALS


def is_monthly(request: httpx.Request) -> bool:
    return request.url.params.get("dataset") == noaa.MONTHLY


def is_years(request: httpx.Request) -> bool:
    return request.url.params.get("dataset") == "global-summary-of-the-year"


def mock(search=None, frost=None, years=None, monthly=None):
    respx.get(noaa.SEARCH).respond(json=search or fixture_json("noaa_normals_search.json"))

    def answer(request: httpx.Request) -> httpx.Response:
        if is_normals(request):
            return httpx.Response(200, json=frost or fixture_json("noaa_normals_frost.json"))
        if is_monthly(request):
            if isinstance(monthly, httpx.Response):
                return monthly
            return httpx.Response(200, json=monthly or fixture_json("noaa_normals_monthly.json"))
        return httpx.Response(200, json=years or fixture_json("noaa_gsoy_emnt.json"))

    respx.get(noaa.DATA).mock(side_effect=answer)


@respx.mock
async def test_frost_dates_and_zone_from_the_nearest_station(client, settings):
    mock()
    result = await noaa.fetch(client, LAT, LON, settings)
    g = result.value
    assert (g.station_id, g.station) == ("USW00023184", "Prescott Love Fld, AZ")
    assert g.station_km == 10.7 and g.station_elevation_m == 1536.8
    assert (g.last_spring_frost, g.first_fall_frost) == ("04-20", "10-27")
    assert g.frost_free_days == 188 and g.last_hard_freeze == "04-01"
    # The zone is the USDA definition applied to the station's yearly minimums.
    minima = [float(y["EMNT"]) for y in fixture_json("noaa_gsoy_emnt.json") if "EMNT" in y]
    assert g.extreme_min_years == len(minima) == 27
    assert g.extreme_min_f == round(sum(minima) / len(minima), 1) == 10.6
    assert g.hardiness_zone == "8a"
    assert (g.heating_degree_days, g.cooling_degree_days) == (4056.2, 1068.1)
    assert "10.7 km away at 1,537 m" in result.note and "USDA" in result.note


@respx.mock
async def test_the_five_nearest_stations_are_asked_for_in_one_request(client, settings):
    mock()
    await noaa.fetch(client, LAT, LON, settings)
    normals = next(c.request for c in respx.calls if is_normals(c.request))
    asked = normals.url.params["stations"].split(",")
    assert asked[:2] == ["USW00023184", "USC00026796"] and len(asked) == noaa.CANDIDATES
    years = next(c.request for c in respx.calls if is_years(c.request))
    assert years.url.params["stations"] == "USW00023184"
    assert years.url.params["dataTypes"] == "EMNT" and years.url.params["units"] == "standard"


@respx.mock
async def test_a_station_without_frost_dates_is_skipped(client, settings):
    frost = fixture_json("noaa_normals_frost.json")
    frost[0][noaa.LAST] = "-7777"  # the nearest station: a flag, not a date
    mock(frost=frost)
    g = (await noaa.fetch(client, LAT, LON, settings)).value
    assert g.station_id == "USC00026796" and g.last_spring_frost == "04-30"


@respx.mock
async def test_a_frost_free_station_is_used_not_skipped(client, settings):
    frost = fixture_json("noaa_normals_frost.json")
    for key in (noaa.LAST, noaa.FIRST, noaa.SEASON, noaa.HARD):
        frost[0][key] = "-4444"  # NOAA: no occurrence
    mock(frost=frost)
    result = await noaa.fetch(client, LAT, LON, settings)
    g = result.value
    assert g.station_id == "USW00023184"  # still the nearest
    assert g.frost_free_days == 365 and g.last_spring_frost is None
    assert "no night at or below 32 °F" in result.note


@respx.mock
async def test_too_few_years_means_no_zone(client, settings):
    years = [y for y in fixture_json("noaa_gsoy_emnt.json") if "EMNT" in y][:6]
    mock(years=years)
    result = await noaa.fetch(client, LAT, LON, settings)
    assert result.value.hardiness_zone is None and result.value.extreme_min_years == 6
    assert "Too few yearly minimums" in result.note
    assert result.value.last_spring_frost == "04-20"  # the frost dates still stand


@respx.mock
async def test_widens_the_search_once_then_says_none(client, settings):
    route = respx.get(noaa.SEARCH).respond(json={"count": 0, "results": []})
    result = await noaa.fetch(client, LAT, LON, settings)
    assert route.call_count == 2  # ±0.6°, then ±1.5°
    assert result.value is None and "No NOAA station" in result.note


@respx.mock
async def test_ncei_errors_are_not_cached_answers(client, settings):
    respx.get(noaa.SEARCH).respond(503, text="Service Unavailable")
    with pytest.raises(AdapterError, match="NOAA NCEI answered HTTP 503"):
        await noaa.fetch(client, LAT, LON, settings)


@pytest.mark.parametrize(
    "f, zone",
    [(-65, "1a"), (-40, "3a"), (-36, "3a"), (-35, "3b"), (10.6, "8a"), (15, "8b"), (69, "13b")],
)
def test_hardiness_zone_bands(f, zone):
    assert noaa.hardiness_zone(f) == zone


def test_station_names():
    assert noaa.station_name("PRESCOTT LOVE FLD, AZ US") == "Prescott Love Fld, AZ"
    assert noaa.station_name("MUND'S PARK, AZ US") == "Mund's Park, AZ"
    assert noaa.station_name("FLAGSTAFF 4 SW, AZ US") == "Flagstaff 4 SW, AZ"
    assert noaa.station_name("USC00021614") == "USC00021614"


def test_dates_and_flags():
    assert noaa._date("   04/30") == "04-30"
    assert noaa._date("-4444") is None and noaa._date(None) is None
    assert noaa._num("  172.0") == 172.0 and noaa._num("-9999") is None
    assert noaa._num("-4444.0") is None and noaa._num("-5555") is None
    assert noaa._never("-4444") and not noaa._never("   04/30")


@respx.mock
async def test_monthly_normals_for_the_same_station(client, settings):
    mock()
    g = (await noaa.fetch(client, LAT, LON, settings)).value
    assert [m.month for m in g.monthly] == list(range(1, 13))
    dec = g.monthly[11]
    assert (dec.tavg_f, dec.precip_in, dec.heating_degree_days) == (38.9, 0.99, 810.6)
    assert dec.snow_in is None  # this station has no snowfall normals
    monthly = next(c.request for c in respx.calls if is_monthly(c.request))
    assert monthly.url.params["stations"] == "USW00023184"
    # The months add up to the annual normals, give or take rounding.
    assert sum(m.heating_degree_days for m in g.monthly) == pytest.approx(4056.2, abs=2)


@respx.mock
async def test_missing_monthly_normals_leave_the_rest(client, settings):
    mock(monthly=[{"DATE": "01", "MLY-TAVG-NORMAL": "40"}])  # not all twelve months
    result = await noaa.fetch(client, LAT, LON, settings)
    assert result.value.monthly is None and result.value.frost_free_days == 188
    assert "no monthly normals" in result.note


@respx.mock
async def test_a_failed_monthly_request_is_retried_next_time(client, settings):
    mock(monthly=httpx.Response(503, text="busy"))
    result = await noaa.fetch(client, LAT, LON, settings)
    assert isinstance(result, Uncacheable)
    assert result.result.value.monthly is None and "reload to retry" in result.result.note
