"""Wind adapter (NOAA NCEI hourly normals), with recorded responses near Prescott, AZ.

The hourly recording is trimmed to two hours a month (midnight and noon on the 15th) of the
8,760; the summary maths is checked against the same rows.
"""

import httpx
import pytest
import respx

from app.adapters import wind
from tests.conftest import LAT, LON, fixture_json


def mock(search=None, hourly=None):
    respx.get(wind.SEARCH).respond(json=search or fixture_json("noaa_wind_search.json"))
    respx.get(wind.DATA).respond(json=hourly or fixture_json("noaa_wind_hourly.json"))


@respx.mock
async def test_wind_from_the_nearest_hourly_station(client, settings):
    mock()
    result = await wind.fetch(client, LAT, LON, settings)
    w = result.value
    assert (w.station_id, w.station) == ("USW00023184", "Prescott Love Fld, AZ")
    assert w.station_km == 10.7
    rows = fixture_json("noaa_wind_hourly.json")
    speeds = [float(r["HLY-WIND-AVGSPD"]) for r in rows]
    assert w.mean_mph == round(sum(speeds) / len(speeds), 1)
    assert [m.month for m in w.months] == list(range(1, 13))
    assert set(w.rose) == set(wind.OCTANTS)
    # The rose counts only the two most common directions an hour, so it can't pass 100%.
    assert sum(w.rose.values()) <= 100
    assert w.prevailing == max(w.rose, key=lambda o: w.rose[o]) == "S"
    assert "10.7 km away" in result.note and "floor" in result.note
    asked = next(c.request for c in respx.calls if c.request.url.path.endswith("/data/v1"))
    assert asked.url.params["dataset"] == wind.HOURLY
    assert asked.url.params["stations"] == "USW00023184"


def test_summary_maths_on_known_hours():
    def hour(date, speed, calm, d1, p1, d2, p2):
        return {
            "DATE": date,
            "HLY-WIND-AVGSPD": speed,
            "HLY-WIND-PCTCLM": calm,
            "HLY-WIND-1STDIR": d1,
            "HLY-WIND-1STPCT": p1,
            "HLY-WIND-2NDDIR": d2,
            "HLY-WIND-2NDPCT": p2,
        }

    rows = [
        hour("01-01T00:00:00", "4.0", "20", "1", "50", "2", "20"),
        hour("01-01T01:00:00", "6.0", "10", "2", "40", "1", "30"),
        hour("07-01T00:00:00", "-9999", "0", "6", "70", "-9999", "-9999"),
    ]
    year, months = wind.summarise(rows)
    assert year["mean_mph"] == 5.0  # the flagged hour is left out
    assert year["rose"]["N"] == pytest.approx((50 + 30) / 3, abs=0.05)
    assert year["rose"]["NE"] == pytest.approx((20 + 40) / 3, abs=0.05)
    assert year["rose"]["SW"] == pytest.approx(70 / 3, abs=0.05)
    assert year["prevailing"] == "SW"  # most often first, weighted: SW 70 > N 50 > NE 40
    assert months[0].prevailing == "N" and months[0].mean_mph == 5.0
    assert months[1].month == 7 and months[1].mean_mph is None


@respx.mock
async def test_no_hourly_station_nearby_says_so(client, settings):
    respx.get(wind.SEARCH).respond(json={"results": []})
    result = await wind.fetch(client, LAT, LON, settings)
    assert result.value is None and "hourly wind normals" in result.note
    assert len(respx.calls) == len(wind.BOXES_DEG)  # widened once, then gave up


@respx.mock
async def test_a_failed_request_raises(client, settings):
    respx.get(wind.SEARCH).respond(json=fixture_json("noaa_wind_search.json"))
    respx.get(wind.DATA).mock(return_value=httpx.Response(503, text="busy"))
    with pytest.raises(Exception, match="503"):
        await wind.fetch(client, LAT, LON, settings)
