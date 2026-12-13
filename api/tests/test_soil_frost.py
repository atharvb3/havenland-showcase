"""Measured soil freezing (NRCS AWDB, recorded 2026-11-07: Table Mountain SCAN's soil temperature
for the winters 2022 to 2025, and three stations' rows) and Minnesota's footing depth for frost
(Rule 1303.1600) on the design freezing index."""

import json

import httpx
import respx

from app import frost_lines
from app.adapters import frost, frost_reports, soil_frost
from tests.conftest import FIXTURES

STATIONS = json.loads((FIXTURES / "awdb_stations.json").read_text(encoding="utf-8"))
NCRFC_ZIP = (FIXTURES / "ncrfc_frost_leech_lake.zip").read_bytes()  # Leech Lake Dam's rows only
STO = json.loads((FIXTURES / "awdb_sto_table_mountain.json").read_text(encoding="utf-8"))
INV = (FIXTURES / "ncei_afi_inventory.txt").read_text(encoding="utf-8")
RTP = (FIXTURES / "ncei_afi_rtp.txt").read_text(encoding="utf-8")


def _stations(request: httpx.Request) -> httpx.Response:
    net = request.url.params["stationTriplets"].rsplit(":", 1)[-1]
    return httpx.Response(200, json=STATIONS.get(net, []))


@respx.mock
async def test_each_winters_bracket_at_the_nearest_station(client, settings):
    respx.get(f"{soil_frost.BASE}/stations").mock(side_effect=_stations)
    data = respx.get(f"{soil_frost.BASE}/data").respond(json=STO)
    r = await soil_frost.fetch(client, 45.89, -111.55, settings)  # Three Forks, MT
    asked = data.calls[0].request.url.params["stationTriplets"]
    assert asked == "808:MT:SCAN,916:MT:SNTL"  # Albro Lake (45 km) asked, has no soil sensors
    [st] = r.value.stations
    assert (st.name, st.network, st.depths_in) == ("Table Mountain", "SCAN", [2, 4, 8, 20, 40])
    assert 9 < st.distance_km < 11 and st.elevation_m == 1362
    assert [(w.winter, w.frozen_to_in, w.not_to_in) for w in st.winters] == [
        (2022, 8, 20),
        (2023, 8, 20),
        (2024, 20, 40),  # 31 °F at 20 in that January
        (2025, 8, 20),
    ]
    assert "building department" in r.note
    # The station lists are kept in data/ for a month: asked once per network.
    await soil_frost.fetch(client, 45.89, -111.55, settings)
    assert len(respx.calls) == len(soil_frost.NETWORKS) + 2


@respx.mock
async def test_no_station_near_is_unknown(client, settings):
    respx.get(f"{soil_frost.BASE}/stations").mock(side_effect=_stations)
    respx.get(frost_reports.URL).respond(content=NCRFC_ZIP)
    data = respx.get(f"{soil_frost.BASE}/data")
    r = await soil_frost.fetch(client, 36.34, -92.39, settings)  # Mountain Home, AR
    assert r.value is None and not data.called
    assert "No NRCS soil-temperature station within 50 km" in r.note
    assert "No NWS frost-depth site within 50 km" in r.note


@respx.mock
async def test_frost_reports_in_the_upper_midwest(client, settings):
    respx.get(f"{soil_frost.BASE}/stations").mock(side_effect=_stations)
    archive = respx.get(frost_reports.URL).respond(content=NCRFC_ZIP)
    r = await soil_frost.fetch(client, 47.20, -94.15, settings)  # near Leech Lake Dam, MN
    rep = r.value.reports
    assert r.value.stations == [] and (rep.nws_id, rep.state) == ("FEDM5", "MN")
    assert 5 < rep.distance_km < 10
    # Winters with 8 reports or more only (2013's 4 and 2023's 2 left out).
    assert [(w.winter, w.peak_in) for w in rep.winters] == [
        (2004, 19), (2005, 10), (2006, 17), (2007, 45), (2008, 21), (2009, 15), (2010, 17),
        (2011, 7),
    ]  # fmt: skip
    assert rep.median_peak_in == 17 and "River Forecast Center" in r.source
    await soil_frost.fetch(client, 47.20, -94.15, settings)
    assert archive.call_count == 1  # summarised into data/ once


@respx.mock
async def test_one_source_failing_leaves_the_other(client, settings):
    respx.get(f"{soil_frost.BASE}/stations").mock(side_effect=_stations)
    respx.get(f"{soil_frost.BASE}/data").respond(json=STO)
    respx.get(frost_reports.URL).respond(503)
    out = await soil_frost.fetch(client, 45.42, -93.95, settings)  # Crescent Lake, MN
    assert "NWS frost reports unreadable" in out.result.note  # shown, and not kept


def test_a_lone_spike_isnt_a_peak():
    assert frost_reports.peak([10, 12, 11, 420, -902, 13]) == 13  # out of range dropped
    assert frost_reports.peak([10, 12, 11, 40, 13]) == 13  # 40 alone above the rest
    assert frost_reports.peak([30, 34, 36, 12]) == 36
    assert frost_reports.peak([0, 0, 0]) == 0


def _element(depth: int, days: dict[str, int], unit: str = "degF") -> dict:
    return {
        "stationElement": {"elementCode": "STO", "heightDepth": -depth, "storedUnitCode": unit},
        "values": [{"date": d, "value": v} for d, v in days.items()],
    }


def _winter(value: int) -> dict[str, int]:
    """Every day of the 2024 winter (Nov 2023 to Apr 2024) at one temperature."""
    import datetime as dt

    day, out = dt.date(2023, 11, 1), {}
    while day <= dt.date(2024, 4, 30):
        out[day.isoformat()] = value
        day += dt.timedelta(days=1)
    return out


def test_brackets_count_only_full_winters_and_contiguous_freezing():
    full_cold, full_warm = _winter(25), _winter(35)
    short = dict(list(_winter(20).items())[:100])  # 100 of 182 days: doesn't count
    _, ws = soil_frost.winters(
        [_element(2, full_cold), _element(8, short), _element(20, full_warm)]
    )
    assert [(w.frozen_to_in, w.not_to_in) for w in ws] == [(2, 20)]
    # A deeper sensor below freezing under one that wasn't is a sensor fault: not counted.
    _, ws = soil_frost.winters([_element(2, full_warm), _element(40, full_cold)])
    assert [(w.frozen_to_in, w.not_to_in) for w in ws] == [(None, 2)]
    # Every sensor below freezing: frozen to at least the deepest, with no lower bound.
    _, ws = soil_frost.winters([_element(4, full_cold), _element(40, _winter(-2), "degC")])
    assert [(w.frozen_to_in, w.not_to_in) for w in ws] == [(40, None)]


def test_minnesota_counties_by_zone():
    d = frost_lines.code_depth({"STATE": "27", "BASENAME": "St. Louis"})
    assert (d.depth_ft, d.zone, d.county) == (5.0, "Zone I", "St. Louis County, MN")
    assert frost_lines.code_depth({"STATE": "27", "BASENAME": "Lac qui Parle"}).depth_ft == 3.5
    assert frost_lines.code_depth({"STATE": "19", "BASENAME": "Clay"}) is None  # Iowa's Clay
    assert len(frost_lines.MN) == 87  # every Minnesota county, once
    marion = frost_lines.code_depth({"STATE": "18", "BASENAME": "Marion"})
    assert (marion.depth_ft, marion.zone, marion.county) == (2.5, None, "Marion County, IN")
    assert frost_lines.code_depth({"STATE": "18", "BASENAME": "LaPorte"}).depth_ft == 3.0
    assert frost_lines.code_depth({"STATE": "18", "BASENAME": "Vanderburgh"}).depth_ft == 2.0
    assert len(frost_lines.TABLES["18"].counties) == 92  # every Indiana county, once
    assert frost_lines.in_a_table_state(47.24, -93.53) and not frost_lines.in_a_table_state(
        45.89, -111.55
    )


@respx.mock
async def test_the_freezing_index_carries_minnesotas_depth(client, settings):
    respx.get(frost.INV_URL).respond(text=INV)
    respx.get(frost.RTP_URL).respond(text=RTP)
    census = respx.get(url__startswith="https://geocoding.geo.census.gov").respond(
        json={"result": {"geographies": {"Counties": [{"STATE": "27", "BASENAME": "Itasca"}]}}}
    )
    r = await frost.fetch(client, 47.24, -93.53, settings)  # Grand Rapids, MN
    v = r.value
    assert (v.code_depth_ft, v.code_zone, v.code_county) == (5.0, "Zone I", "Itasca County, MN")
    assert v.code_rule == "Minnesota Rules 1303.1600" and "1303.1600" in r.source
    assert census.called
    # Outside Minnesota, Census isn't asked.
    census.reset()
    r = await frost.fetch(client, 45.89, -111.55, settings)
    assert r.value.code_depth_ft is None and not census.called
    assert "building department" in r.note


@respx.mock
async def test_a_county_failure_is_shown_and_not_kept(client, settings):
    respx.get(frost.INV_URL).respond(text=INV)
    respx.get(frost.RTP_URL).respond(text=RTP)
    respx.get(url__startswith="https://geocoding.geo.census.gov").respond(503)
    out = await frost.fetch(client, 47.24, -93.53, settings)
    assert out.result.value is None or out.result.value.code_depth_ft is None
    assert "county couldn't be read" in out.result.note
