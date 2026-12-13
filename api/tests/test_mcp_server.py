"""The MCP server's tools against a mocked Havenland API: they pass the API's answers through
(sources and unknowns included), trim what's too big, and score a land scout like the web app."""

import pytest
import respx

from app import mcp_server as m


@pytest.fixture(autouse=True)
def fresh_client():
    m._client = None
    yield
    m._client = None


def scout_answer(values: dict[str, list], unknown: tuple[str, ...] = ()) -> dict:
    layers = {
        k: {"status": "ok", "source": f"src {k}", "note": None, "values": v}
        for k, v in values.items()
    }
    for k in unknown:
        layers[k] = {"status": "unknown", "source": f"src {k}", "note": "timed out", "values": []}
    return {
        "box": [-112.0, 34.0, -111.996, 34.003],
        "cols": 4,
        "rows": 3,
        "cell_m": 100.0,
        "layers": layers,
        "retrieved_at": "2026-10-30T00:00:00+00:00",
    }


ALL_OK = {
    "slope_pct": [5] * 12,
    "flood_share": [0] * 12,
    "wetland_share": [0] * 12,
    "burn_prob": [0.001] * 12,
    "septic_share": [1] * 12,
    "prime_share": [0] * 12,
    "road_m": [100] * 12,
    "town_km": [10] * 12,
}


async def test_tools_pass_the_api_through():
    with respx.mock(base_url=m.API) as api:
        api.get("/zoning").respond(json={"status": "zoned", "district": "R1L-175", "rules": []})
        api.get("/sites").respond(
            json=[
                {
                    "id": "a",
                    "name": "Oak View",
                    "lat": 34.6,
                    "lon": -112.5,
                    "parcel": {"acres": 10.65},
                }
            ]
        )
        z = await m.zoning_at(34.6822, -112.5306)
        sites = await m.list_sites()
    assert z["district"] == "R1L-175"
    assert sites == [
        {
            "id": "a",
            "name": "Oak View",
            "lat": 34.6,
            "lon": -112.5,
            "parcel_acres": 10.65,
            "has_scan": False,
        }
    ]


async def test_parcel_outline_is_summarised_and_errors_are_plain():
    ring = [[-112.53, 34.68], [-112.52, 34.68], [-112.52, 34.69]]
    with respx.mock(base_url=m.API) as api:
        api.get("/parcels/at").respond(json={"parcel_id": "100-17-015G", "ring": ring})
        api.get("/fit").respond(404, json={"detail": "No such place"})
        p = await m.parcel_at(34.68, -112.53)
        f = await m.how_it_fits(0, 0)
    assert p["outline"] == {"points": 3, "box": [-112.53, 34.68, -112.52, 34.69]}
    assert "ring" not in p
    assert f == {"error": "Havenland answered 404: No such place"}


async def test_an_api_that_isnt_running_says_so():
    with respx.mock(base_url=m.API) as api:
        api.get("/data").mock(side_effect=m.httpx.ConnectError("refused"))
        d = await m.site_facts(34.6, -112.5)
    assert "didn't answer" in d["error"] and "Is it running?" in d["error"]


async def test_scout_area_scores_like_the_web_app():
    slope = [5, 5, 5, 5, 20, 20, 5, 5, 5, 5, 5, 5]
    flood = [0, 0, 0, 0, 0, 0.5, 0, 0, 0, 0, 0, 0]
    with respx.mock(base_url=m.API) as api:
        api.get("/scout").respond(
            json=scout_answer({**ALL_OK, "slope_pct": slope, "flood_share": flood})
        )
        r = await m.scout_area(-112.0, 34.0, -111.996, 34.003)
    acre = 100 * 100 / 4046.86
    assert r["acres"]["fits"] == round(10 * acre, 1)
    assert r["acres"]["misses_one"] == round(acre, 1)  # slope alone
    assert r["kept_out_only_by"] == {"slope": round(acre, 1)}
    assert len(r["largest_fits"]) == 1 and r["largest_fits"][0]["acres"] == round(10 * acre, 1)
    assert r["unknown_layers"] == []


async def test_scout_area_never_matches_on_an_unknown_layer():
    with respx.mock(base_url=m.API) as api:
        api.get("/scout").respond(json=scout_answer(ALL_OK, unknown=("burn_prob",)))
        r = await m.scout_area(-112.0, 34.0, -111.996, 34.003)
        r2 = await m.scout_area(-112.0, 34.0, -111.996, 34.003, max_burn_pct=None)
    assert r["acres"]["fits"] == 0 and r["largest_fits"] == []
    assert r["unknown_layers"] == [{"layer": "burn_prob", "why": "timed out"}]
    assert r2["acres"]["fits"] > 0


async def test_the_tools_are_registered():
    names = {t.name for t in await m.server.list_tools()}
    assert names == {
        "find_place",
        "site_facts",
        "how_it_fits",
        "parcel_at",
        "zoning_at",
        "soils_at",
        "flood_and_wetlands",
        "list_sites",
        "scout_area",
    }
