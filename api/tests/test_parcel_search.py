"""Parcel-number search: each layer's number fields found by probing its reader, the number tried
in its written forms, and the parcel built as "Look up parcel" builds it (recorded answers)."""

import httpx
import respx

from app import parcels
from app.parcel_search import id_fields, parcel_by_number, searchable, variants
from tests.conftest import fixture_json

EMPTY = {"type": "FeatureCollection", "features": []}
YAVAPAI = next(s for s in parcels.SERVICES if s.covers == "Yavapai County, AZ")
MONTANA = next(s for s in parcels.SERVICES if s.covers == "Montana")


def test_number_fields_come_from_each_reader():
    assert id_fields(YAVAPAI) == ("PARLABEL", "PARCEL_ID")
    assert id_fields(MONTANA) == ("PARCELID",)
    us = [s for s in parcels.SERVICES if s.country == "US" and s.query is None]
    assert all(id_fields(s) for s in us)  # every point-query layer is searchable


def test_written_forms():
    assert variants(" 100-17-015g ") == ["100-17-015g", "100-17-015G", "10017015G"]
    assert variants("06120906101010000") == ["06120906101010000"]


def mock_state(router, state: str, answer) -> list[str]:
    """Every layer in the state answers EMPTY except through `answer(svc, where)`."""
    wheres: list[str] = []

    def reply(request: httpx.Request):
        where = request.url.params.get("where", "")
        wheres.append(where)
        url = str(request.url).split("?")[0]
        svc = next(s for s in parcels.SERVICES if s.url == url)
        got = answer(svc, where)
        return httpx.Response(200, json=got if got is not None else EMPTY)

    for s in parcels.SERVICES:
        if s.country == "US" and s.state == state:
            router.get(s.url).mock(side_effect=reply)
    return wheres


async def test_finds_a_yavapai_parcel_by_its_number(client):
    fixture = fixture_json("parcel_yavapai_oakview.json")
    with respx.mock(assert_all_called=False) as router:
        mock_state(
            router,
            "AZ",
            lambda svc, where: fixture if svc is YAVAPAI and "'100-17-015G'" in where else None,
        )
        r = await parcel_by_number(client, "AZ", "100-17-015g", "Yavapai County")
    assert r.record is not None
    assert (r.record.source, r.record.state) == (YAVAPAI.name, "AZ")
    assert r.record.parcel_id == "100-17-015G"
    assert len(r.record.ring) >= 3 and 34.6 < r.lat < 34.8 and -112.6 < r.lon < -112.4
    assert YAVAPAI.name in r.searched
    assert "REDACTED" not in r.record.model_dump_json()


async def test_a_number_typed_without_its_dashes_is_found_by_its_compact_form(client):
    fixture = fixture_json("parcel_yavapai_oakview.json")
    with respx.mock(assert_all_called=False) as router:
        wheres = mock_state(
            router,
            "AZ",
            lambda svc, where: fixture if svc is YAVAPAI and "LIKE '1%0%0%1%7" in where else None,
        )
        r = await parcel_by_number(client, "AZ", "10017015G", "Yavapai")
    assert r.record is not None and r.record.parcel_id == "100-17-015G"
    assert any("LIKE" in w for w in wheres)


async def test_a_like_match_with_another_number_isnt_taken(client):
    # The LIKE answers a parcel whose number compacts to something else: not this one.
    fixture = fixture_json("parcel_yavapai_oakview.json")
    with respx.mock(assert_all_called=False) as router:
        mock_state(router, "AZ", lambda svc, where: fixture if "LIKE" in where else None)
        r = await parcel_by_number(client, "AZ", "1007015G", None)
    assert r.record is None


async def test_nothing_found_says_where_it_looked(client):
    with respx.mock(assert_all_called=False) as router:
        mock_state(router, "MT", lambda svc, where: None)
        r = await parcel_by_number(client, "MT", "123-456", None)
    assert r.record is None and MONTANA.name in r.searched
    ok, rest = searchable("TX", None)
    assert any("Texas" in s.covers for s in rest)  # Texas is asked by identify: not searchable


def _feat(props: dict, lon: float, lat: float) -> dict:
    ring = [[lon, lat], [lon + 0.001, lat], [lon + 0.001, lat + 0.001], [lon, lat]]
    return {
        "type": "Feature",
        "properties": props,
        "geometry": {"type": "Polygon", "coordinates": [ring]},
    }


async def test_a_named_county_only_takes_its_own_parcel(client):
    boulder = _feat(
        {"parcel_id": "R0027773", "countyName": "Boulder", "landAcres": 6.64}, -105.2, 40.0
    )
    park = _feat({"parcel_id": "R0027773", "countyName": "Park", "landAcres": 5}, -105.6, 39.2)
    for answer, county, expect, elsewhere in [
        ([boulder, park], "Park", "Park", ["Boulder"]),
        ([boulder], "Park County", None, ["Boulder"]),
        ([boulder, park], None, "Boulder", ["Park"]),
    ]:
        with respx.mock(assert_all_called=False) as router:
            mock_state(
                router, "CO",
                lambda svc, where, a=answer: {"type": "FeatureCollection", "features": a}
                if "R0027773" in where and "LIKE" not in where else None,
            )  # fmt: skip
            r = await parcel_by_number(client, "CO", "R0027773", county)
        assert (r.record.county if r.record else None) == expect
        assert r.elsewhere == elsewhere


def test_a_county_code_in_front_is_also_tried():
    assert "001-04352-000" in variants("005-001-04352-000")


async def test_a_county_search_still_finds_a_record_that_names_no_county(client):
    # Vermont's statewide layer keeps parcels by town: its records carry no county.
    vt = next(s for s in parcels.SERVICES if s.state == "VT")
    field = id_fields(vt)[0]
    feat = _feat({field: "159-050-10527"}, -72.3, 44.0)
    with respx.mock(assert_all_called=False) as router:
        mock_state(
            router, "VT",
            lambda svc, where: {"type": "FeatureCollection", "features": [feat]}
            if svc is vt and "159-050-10527" in where else None,
        )  # fmt: skip
        r = await parcel_by_number(client, "VT", "159-050-10527", "Orange")
    assert r.record is not None and r.record.parcel_id == "159-050-10527"


@respx.mock
async def test_a_server_that_refuses_paging_is_asked_again_without_it(client):
    """Grundy County IL answers a page size with "Pagination is not supported" (2026-11-07)."""
    from app.parcel_search import _get

    svc = next(s for s in parcels.SERVICES if "Grundy" in s.name)
    ring = [[-88.40, 41.28], [-88.41, 41.28], [-88.41, 41.29], [-88.40, 41.28]]
    feat = {"type": "Feature", "properties": {"PIN": "0534400005"},
            "geometry": {"type": "Polygon", "coordinates": [ring]}}  # fmt: skip
    calls = []

    def answer(request):
        calls.append(dict(request.url.params))
        if "resultRecordCount" in request.url.params:
            return httpx.Response(200, json={"error": {"code": 400,
                                  "message": "Pagination is not supported."}})  # fmt: skip
        return httpx.Response(200, json={"type": "FeatureCollection", "features": [feat] * 12})

    respx.get(url__startswith=svc.url).mock(side_effect=answer)
    data = await _get(client, svc, {"where": "1=1", "f": "geojson", "resultRecordCount": "10"})
    assert len(calls) == 2 and "resultRecordCount" not in calls[1]
    assert len(data["features"]) == 10
