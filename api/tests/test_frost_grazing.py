"""The design air freezing index (NOAA NCEI, recorded station rows) and the soil survey's
grazing and frost fields (recorded SSURGO and EDIT answers, 2026-11-07)."""

import respx

from app.adapters import frost, ssurgo
from tests.conftest import FIXTURES

INV = (FIXTURES / "ncei_afi_inventory.txt").read_text(encoding="utf-8")
RTP = (FIXTURES / "ncei_afi_rtp.txt").read_text(encoding="utf-8")


@respx.mock
async def test_the_nearest_station_and_its_100_year_index(client, settings):
    respx.get(frost.INV_URL).respond(text=INV)
    respx.get(frost.RTP_URL).respond(text=RTP)
    r = await frost.fetch(client, 45.89, -111.55, settings)  # Three Forks, MT
    v = r.value
    assert v.station == "Trident, MT" and 8 < v.distance_km < 10
    assert (v.design_afi_f_days, v.typical_afi_f_days) == (1811, 717)
    assert v.record.startswith("representative") and r.unit == "°F-days"
    assert "R403.3" in r.note and "building department" in r.note
    r = await frost.fetch(client, 36.34, -92.39, settings)  # read from data/ the second time
    assert r.value.station == "Mtn Home 1 NNW, AR" and r.value.design_afi_f_days == 992
    assert len(respx.calls) == 2


@respx.mock
async def test_no_station_near_is_unknown(client, settings):
    respx.get(frost.INV_URL).respond(text=INV)
    respx.get(frost.RTP_URL).respond(text=RTP)
    r = await frost.fetch(client, 40.0, -100.0, settings)  # far from the three
    assert r.value is None and "within 80 km" in r.note


def test_the_return_period_columns():
    rows = frost.parse_return_periods(RTP)
    assert [v for v, _ in rows["USC00026796"]] == [12, 17, 27, 30, 39, 58, 78, 104, 108, 142, 186]
    assert {f for _, f in rows["USC00026796"]} == {"R"}
    bad = "USC00099999" + " " * 7 + "-7777  " * 11  # NCEI's special value, no flag
    assert all(v is None for v, _ in frost.parse_return_periods(bad.ljust(94))["USC00099999"])


COLS = ["muname", "compname", "comppct_r", "drainagecl", "farmlndcl", "hydgrp", "septic",
        "frostact", "rsprod_l", "rsprod_r", "rsprod_h", "ecosite", "aum_crop", "aum_l", "aum_r",
        "aum_h", "saverest"]  # fmt: skip
# Recorded at Three Forks MT, Prescott AZ and Mountain Home AR (2026-11-07), trimmed.
THREE_FORKS = [["Ryell-Rivra-Fairway complex", "Ryell", "35", None, None, None, None, "Moderate",
                "800", "1200", "1500", "R044BA032MT", "Pasture", None, "1.2", None,
                "9/7/2026 4:46:36 PM"]]  # fmt: skip
PRESCOTT = [["Balon sandy loam, 0 to 15 percent slopes", "Balon", "95", None, None, None, None,
             "None", None, None, None, "R038XA113AZ", None, None, None, None,
             "9/11/2026 2:10:35 PM"]]  # fmt: skip
EDIT_ANSWER = {"annualProduction": [
    {"plantTypeCode": 3, "plantType": "Grass/Grasslike", "low": 360, "rv": 750, "high": 1100},
    {"plantTypeCode": "", "plantType": "Total", "low": 392, "rv": 905, "high": 1555}]}  # fmt: skip


@respx.mock
async def test_range_production_pasture_and_frost_action(client, settings):
    respx.post(ssurgo.URL).respond(json={"Table": [COLS, *THREE_FORKS]})
    edit = respx.get(url__startswith=ssurgo.EDIT_URL).respond(json=EDIT_ANSWER)
    r = await ssurgo.fetch(client, 45.89, -111.55, settings)
    c = r.value[0]
    assert (c.range_prod_low, c.range_prod, c.range_prod_high) == (800, 1200, 1500)
    assert (c.pasture_aum, c.pasture_crop, c.frost_action) == (1.2, "Pasture", "Moderate")
    assert c.ecosite == "R044BA032MT" and c.ecosite_prod is None and not edit.called
    assert c.survey_date == "2026-09-07" and "EDIT" not in r.source


@respx.mock
async def test_the_ecological_site_fills_in_where_the_survey_has_no_production(client, settings):
    respx.post(ssurgo.URL).respond(json={"Table": [COLS, *PRESCOTT]})
    edit = respx.get(f"{ssurgo.EDIT_URL}/038X/R038XA113AZ/1/1/1/annual-production.json").respond(
        json=EDIT_ANSWER
    )
    r = await ssurgo.fetch(client, 34.54, -112.47, settings)
    c = r.value[0]
    assert edit.called and (c.ecosite_prod_low, c.ecosite_prod, c.ecosite_prod_high) == (
        392,
        905,
        1555,
    )
    assert c.range_prod is None and c.frost_action == "None" and "EDIT" in r.source


@respx.mock
async def test_a_retired_ecological_site_id_is_followed_once(client):
    old = f"{ssurgo.EDIT_URL}/044B/R044BA032MT/1/1/1/annual-production.json"
    new = f"{ssurgo.EDIT_URL}/044B/EX044B01A032/1/1/1/annual-production.json"
    page = f'<!DOCTYPE html><html><head><meta http-equiv="refresh" content="0;url=\'{new}\'" />'
    respx.get(old).respond(text=page, headers={"content-type": "text/html"})
    respx.get(new).respond(json={"annualProduction": [
        {"plantType": "Total", "low": 1325, "rv": 1551, "high": 1951}]})  # fmt: skip
    assert await ssurgo.ecosite_production(client, "R044BA032MT") == (1325, 1551, 1951)
    assert await ssurgo.ecosite_production(client, "not an id") is None
