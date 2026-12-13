"""Existing buildings from FEMA USA Structures, with a recorded response (5 footprints)."""

import httpx
import pytest
import respx

from app import structures
from app.adapters.base import AdapterError
from app.cache import ResponseCache
from tests.conftest import fixture_json

LAT, LON = 34.68221, -112.53064


@pytest.fixture
def cache(tmp_path):
    c = ResponseCache(tmp_path / "cache.sqlite")
    yield c
    c.close()


@respx.mock
async def test_footprints_with_what_fema_knows(client, cache):
    route = respx.get(structures.URL).respond(json=fixture_json("usa_structures_sample.json"))
    res = await structures.structures_at(client, cache, LAT, LON, 300)
    assert len(res.structures) == 5 and res.note is None
    s = res.structures[3]
    assert s.id == "52550794" and s.occupancy == "Residential"
    assert s.use == "Single Family Dwelling" and s.area_m2 == pytest.approx(343.69)
    assert s.height_m is None  # not measured here: unknown, not guessed
    assert s.imagery_date == "2024-09-24" and s.made_by == "ORNL"
    assert len(s.footprint) == 9 and s.footprint[0] == s.footprint[-1]
    params = route.calls[0].request.url.params
    assert params["f"] == "geojson" and "PROP_ADDR" not in params["outFields"]
    # Cached: a second ask doesn't go out again.
    await structures.structures_at(client, cache, LAT, LON, 300)
    assert route.call_count == 1


@respx.mock
async def test_pages_through_dense_areas(client, cache, monkeypatch):
    monkeypatch.setattr(structures, "PAGE", 2)
    page = fixture_json("usa_structures_sample.json")
    full = {**page, "features": page["features"][:2]}
    last = {**page, "features": page["features"][2:3]}
    route = respx.get(structures.URL).mock(
        side_effect=[httpx.Response(200, json=full), httpx.Response(200, json=last)]
    )
    res = await structures.structures_at(client, cache, LAT, LON, 300)
    assert len(res.structures) == 3
    assert [c.request.url.params["resultOffset"] for c in route.calls] == ["0", "2"]


@respx.mock
async def test_outside_the_us_and_errors(client, cache):
    res = await structures.structures_at(client, cache, 45.62, 1.73, 300)
    assert res.structures == [] and "US" in res.note
    respx.get(structures.URL).respond(json={"error": {"code": 400, "message": "bad"}})
    with pytest.raises(AdapterError):
        await structures.structures_at(client, cache, LAT, LON, 300)
    respx.get(structures.URL).respond(json={"type": "FeatureCollection", "features": []})
    empty = await structures.structures_at(client, cache, LAT, LON, 300)
    assert empty.note == "No mapped structures here"
