"""Parcels abroad (app/cadastres.py), with each cadastre's answer recorded live on 2026-10-26 at
a rural test point (owner-type and legal-basis fields redacted; none of them carry names)."""

import json

import httpx
import pytest
import respx

from app import cadastres, parcels
from tests.conftest import fixture_bytes

# covers: (point, fixture, parcel id, municipality, register acres, a word in the legal text)
SAMPLES = {
    "France": ((45.6, 1.7), "cadastre_fr.json", "19036000CR0046", "Chamberet", 8.37, "CR"),
    "Netherlands": (
        (53.05, 5.80),
        "cadastre_nl.json",
        "Akkrum C 584",
        "Akkrum",
        6.23,
        "perceel 584",
    ),
    "Poland": (
        (52.3, 21.5),
        "cadastre_pl.txt",
        "141214_5.0018.413",
        "Stanisławów",
        None,
        "Retków",
    ),
    "Spain": ((39.6, -3.9), "cadastre_es.xml", "45125A02200027", None, 2.74, "00027"),
    "Czechia": (
        (49.7, 15.5),
        "cadastre_cz.xml",
        "767051-860/1",
        "Tis",
        47.28,
        "Tis u Habrů",
    ),
    "North Rhine-Westphalia, Germany": (
        (51.6, 7.9),
        "cadastre_de_nw.xml",
        "05139300300083______",
        "Hamm",
        7.67,
        "Gemarkung Wambeln",
    ),
    "Brandenburg, Germany": (
        (52.3, 13.9),
        "cadastre_de_bb.xml",
        "12146400200005______",
        "Storkow (Mark)",
        28.99,
        "Rieplos",
    ),
    "Hesse, Germany": (
        (50.6, 9.2),
        "cadastre_de_he.xml",
        "06279500500070______",
        "Feldatal",
        1.53,
        "Flurstück 70",
    ),
    "Berlin, Germany": (
        (52.42, 13.2),
        "cadastre_de_be.json",
        "11003500100663____",
        "Steglitz-Zehlendorf",
        1.56,
        "Zehlendorf",
    ),
    "Estonia": (
        (58.5, 25.5),
        "cadastre_ee.json",
        "75903:003:0045",
        "Põhja-Sakala vald",
        49.42,
        "Sürgavere",
    ),
    "Portugal (where the cadastro predial is complete)": (
        (38.6, -7.9),
        "cadastre_pt.json",
        "AAA000910989",
        None,
        16.75,
        None,
    ),
    "Flanders, Belgium": (
        (50.9, 3.5),
        "cadastre_be_vlg.json",
        "45017C1191/00G000",
        None,
        None,
        "1191G",
    ),
    "Norway": ((60.65, 11.25), "cadastre_no.json", "3413-83/38", None, None, "83/38"),
    "Switzerland": ((46.9, 7.3), "cadastre_ch.json", "CH634681353759", None, None, "1083"),
    "New Zealand": (
        (-40.3, 175.5),
        "cadastre_nz.json",
        "Lot 2 DP 522474",
        "Wellington",
        45.0,
        "Fee Simple",
    ),
    "Queensland, Australia": (
        (-27.3, 151.5),
        "cadastre_au_qld.json",
        "10A344",
        "Toowoomba Regional",
        40.0,
        "Lot 10 on A344",
    ),
    "New South Wales, Australia": (
        (-33.3, 149.0),
        "cadastre_au_nsw.json",
        "21//DP567429",
        None,
        None,
        "DP567429",
    ),
    "Australian Capital Territory": (
        (-35.45, 149.05),
        "cadastre_au_act.json",
        "160000000120",
        "Paddys River",
        None,
        "Block 0/120",
    ),
    "Victoria, Australia": (
        (-37.3, 143.6),
        "cadastre_au_vic.json",
        "151A\\PP2989",
        None,
        None,
        "TP573788",
    ),
    "British Columbia, Canada": (
        (50.2, -119.5),
        "cadastre_ca_bc.json",
        "015-068-528",
        "Regional District of Central Okanagan",
        None,
        "KAP1968",
    ),
}


def by_covers(covers: str) -> parcels.Service:
    return next(s for s in parcels.SERVICES if s.covers == covers)


def test_every_service_abroad_has_a_recorded_answer():
    abroad = {s.covers for s in parcels.SERVICES if s.country != "US"}
    assert abroad == set(SAMPLES)


@pytest.mark.parametrize("covers", SAMPLES)
@respx.mock
async def test_each_cadastre_reads_its_parcel(client, tmp_path, covers):
    (lat, lon), fixture, pid, municipality, acres, legal = SAMPLES[covers]
    svc = by_covers(covers)
    assert svc.covers_point(lat, lon)
    for other in parcels.services_at(lat, lon):  # neighbours whose boxes reach here: nothing
        respx.get(other.url.split("?")[0]).respond(json={"type": "FeatureCollection"})
    respx.get(svc.url.split("?")[0]).respond(content=fixture_bytes(fixture))
    p = await parcels.parcel_at(client, tmp_path, lat, lon)
    assert p.source == svc.name and p.country == svc.country
    assert (p.parcel_id, p.county, p.acres_assessor) == (pid, municipality, acres)
    if legal:
        assert legal in p.legal
    assert p.acres_mapped > 0 and len(p.ring) >= 3
    assert "cadastre's mapped outline" in p.note and "REDACTED" not in p.model_dump_json()
    if acres:  # the register's area and the mapped one agree at these points
        assert p.acres_mapped == pytest.approx(acres, rel=0.06)


@respx.mock
async def test_queries_put_latitude_first_where_the_crs_says_so(client):
    nrw = by_covers("North Rhine-Westphalia, Germany")
    route = respx.get(nrw.url).respond(content=fixture_bytes("cadastre_de_nw.xml"))
    feats = await nrw.query(client, nrw, 51.6, 7.9, 0)
    bbox = route.calls[0].request.url.params["bbox"].split(",")
    assert 51.5 < float(bbox[0]) < 51.7 and 7.8 < float(bbox[1]) < 8.0  # lat, lon
    lon, lat = feats[0]["geometry"]["coordinates"][0][0]  # a Polygon; GeoJSON: lon, lat
    assert 7.8 < lon < 8.0 and 51.5 < lat < 51.7
    # A wider box for the nearby search, as a box about 40 m across each way.
    await nrw.query(client, nrw, 51.6, 7.9, parcels.NEAR_M)
    s, w, n, e = map(float, route.calls[1].request.url.params["bbox"].split(",")[:4])
    assert (n - s) * 111_320 == pytest.approx(2 * parcels.NEAR_M, rel=0.01)


@respx.mock
async def test_france_asks_with_a_point_then_a_box(client):
    fr = by_covers("France")
    route = respx.get(fr.url).respond(content=fixture_bytes("cadastre_fr.json"))
    await fr.query(client, fr, 45.6, 1.7, 0)
    await fr.query(client, fr, 45.6, 1.7, 40)
    shapes = [json.loads(c.request.url.params["geom"])["type"] for c in route.calls]
    assert shapes == ["Point", "Polygon"]


@respx.mock
async def test_poland_cannot_search_nearby_and_says_no_parcel_plainly(client):
    pl = by_covers("Poland")
    route = respx.get(pl.url).respond(text="-1 brak wyników")
    assert await pl.query(client, pl, 52.3, 21.5, parcels.NEAR_M) == []
    assert route.call_count == 0  # nothing asked for the nearby search
    assert await pl.query(client, pl, 52.3, 21.5, 0) == []  # "-1": no parcel at the point


def test_uldk_answers_are_read_or_refused():
    with pytest.raises(parcels.AdapterError):
        cadastres.uldk_parse("0\nSRID=4326;POLYGON((1 1,2 2,1 2,1 1))|only-two", "ULDK")
    multi = "0\nSRID=4326;MULTIPOLYGON(((0 0,1 0,1 1,0 0)),((5 5,6 5,6 6,5 5)))|a|b|c|d|e|f"
    [f] = cadastres.uldk_parse(multi, "ULDK")
    assert f["geometry"]["type"] == "MultiPolygon" and len(f["geometry"]["coordinates"]) == 2
    assert f["properties"]["parcel"] == "f"


def test_a_wfs_exception_is_an_error_not_an_empty_answer():
    report = (
        b'<?xml version="1.0"?><ExceptionReport xmlns="http://www.opengis.net/ows/1.1">'
        b'<Exception exceptionCode="OperationProcessingFailed"/></ExceptionReport>'
    )
    with pytest.raises(parcels.AdapterError):
        cadastres.gml_features(report, "WFS")
    with pytest.raises(parcels.AdapterError):
        cadastres.gml_features(b"<html>maintenance", "WFS")


@respx.mock
async def test_one_service_failing_doesnt_hide_anothers_parcel(client, tmp_path):
    # Brandenburg and Berlin overlap: Brandenburg down, Berlin's parcel still comes through.
    lat, lon = 52.42, 13.2
    respx.get(by_covers("Brandenburg, Germany").url).mock(side_effect=httpx.ConnectError("down"))
    respx.get(by_covers("Berlin, Germany").url).respond(
        content=fixture_bytes("cadastre_de_be.json")
    )
    p = await parcels.parcel_at(client, tmp_path, lat, lon)
    assert p.state == "BE"
    # With nothing found and a service down, it's an error, not a cached "no parcel here".
    respx.get(by_covers("Berlin, Germany").url).respond(json={"features": []})
    with pytest.raises(httpx.ConnectError):
        await parcels.parcel_at(client, tmp_path, 52.3, 13.25)
    assert not any((tmp_path / "parcels").glob("*.json")) or all(
        f.read_text() != "null" for f in (tmp_path / "parcels").glob("*.json")
    )


def test_land_use_and_register_wording():
    nrw = by_covers("North Rhine-Westphalia, Germany")
    rec = nrw.read({"tntxt": "Landwirtschaft;31004|Wald;500", "flaeche": "31504"})
    assert rec["land_use"] == "Landwirtschaft (31,004 m²), Wald (500 m²)"
    assert rec["acres"] == 7.78  # 31,504 m², to 0.01 acre
    bc = by_covers("British Columbia, Canada")
    assert bc.read({"MUNICIPALITY": "Kelowna"})["county"] == "Kelowna"
    assert bc.read({"MUNICIPALITY": "Rural", "REGIONAL_DISTRICT": "RDCO"})["county"] == "RDCO"
    nsw = by_covers("New South Wales, Australia")
    assert nsw.read({"planlotarea": "4000", "planlotareaunits": "m2"})["acres"] > 0.98
    assert nsw.read({"planlotarea": "4000", "planlotareaunits": None})["acres"] is None
