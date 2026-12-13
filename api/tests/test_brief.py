"""Site brief: facts in, Ollama mocked, and no number in the brief that isn't in the facts."""

import json

import httpx
import pytest
import respx
from fastapi.testclient import TestClient

from app import brief
from app.main import create_app
from tests.conftest import LAT, LON
from tests.test_api import upstream  # noqa: F401  (fixture: every data source mocked)

OLLAMA = "http://127.0.0.1:11434"


def clean_brief(api, site_id) -> str:
    """A brief that quotes only the site's real (recorded-fixture) numbers."""
    d = api.get(f"/sites/{site_id}/data").json()
    kwh = d["solar_10kw"]["value"]["annual_kwh"]
    frost = d["climate_10yr"]["value"]["frost_days_yr"]
    return f"""## Summary
Prescott test sits at {d["elevation_m"]["value"]} m.

## Strengths
- A 10 kW array would make about {kwh:,.0f} kWh per year.

## Risks and open questions
- {frost:g} frost days per year.

## Verify in person
- Water rights, zoning, septic, wildfire, flood, and road access."""


def test_numbers_in_ignores_list_markers_and_reads_commas():
    assert brief.numbers_in("1. first\n2) second\nmakes 17,893 kWh at 20.4%") == ["17,893", "20.4"]


def test_rounded_and_reformatted_numbers_count_as_quoted():
    allowed = brief.allowed_values(["Elevation: 1517.2 m", "Solar: 17893 kWh per year"])
    assert brief.unverified("about 1,517 m and 1517.2 m, 17,893 kWh", allowed) == []
    assert brief.unverified("that's 4,978 ft", allowed) == ["4,978"]


def test_redact_removes_only_the_stray_number():
    out = brief.redact("1517.2 m or 4,978 ft", ["4,978"])
    assert out == "1517.2 m or [number removed] ft"


@pytest.fixture
def api(settings):
    with TestClient(create_app(settings)) as c:
        yield c


@pytest.fixture
def site_id(api, upstream):  # noqa: F811
    upstream.get(f"{OLLAMA}/api/tags").respond(
        json={
            "models": [
                {"name": "nomic-embed-text:latest", "size": 274_000_000},
                {"name": "qwen3:8b", "size": 5_000_000_000},
                {"name": "qwen3.8:27b", "size": 17_000_000_000},
            ]
        }
    )
    sid = api.post("/sites", json={"name": "Prescott test", "lat": LAT, "lon": LON}).json()["id"]
    api.put(
        f"/sites/{sid}/layout",
        json={
            "blocks": [
                {"id": "a", "type": "cabin", "position": [0, 0, 0]},
                {"id": "b", "type": "solar_row", "position": [5, 0, 0], "kw": 4},
            ]
        },
    )
    return sid


def _reply(text: str):
    return {"message": {"role": "assistant", "content": text}, "done": True}


def test_brief_uses_only_facts_and_passes_the_check(api, upstream, site_id):  # noqa: F811
    CLEAN = clean_brief(api, site_id)
    chat = upstream.post(f"{OLLAMA}/api/chat").respond(json=_reply(CLEAN))
    res = api.post(f"/sites/{site_id}/brief")
    assert res.status_code == 200
    b = res.json()
    assert b["model"] == "qwen3.8:27b"  # largest chat model, embeddings skipped
    assert b["removed_numbers"] == [] and b["attempts"] == 1
    assert b["numbers_checked"] > 0

    sent = json.loads(chat.calls[0].request.content)
    assert sent["think"] is False
    facts = sent["messages"][1]["content"]
    assert "Elevation: 1517.2 m" in facts
    assert "Planned layout: 1 cabin, 1 solar row" in facts
    assert "Planned solar: 4 kW" in facts
    assert "hydrologic soil group C means slow infiltration" in facts
    assert "FEMA flood zone X, outside the 100- and 500-year floodplains on FEMA's map" in facts
    assert "Zoning: unknown" in facts  # TIGERweb gave no county
    assert "annual wildfire burn probability" in facts
    assert "Groundwater: the nearest monitored well," in facts and "feet below ground" in facts
    assert "Growing season at the Prescott Love Fld, AZ weather station, 10.7 km away" in facts
    assert "188 frost-free days" in facts and "USDA hardiness zone 8a" in facts
    assert "4056 heating degree days and 1068 cooling degree days" in facts
    assert "Wind at the Prescott Love Fld, AZ weather station, 10.7 km away" in facts
    assert "most often from the S" in facts
    assert "Seismic design category C (ASCE 7-22, homes on untested soil)" in facts
    assert (
        "Climate projections for the Upper Verde watershed (an area average, model decades): "
        "days at or above 95 °F a year go from 26 in the 2010s to 38 in the 2050s" in facts
    )


def test_stray_numbers_get_one_retry(api, upstream, site_id):  # noqa: F811
    CLEAN = clean_brief(api, site_id)
    chat = upstream.post(f"{OLLAMA}/api/chat")
    chat.side_effect = [
        respx.MockResponse(json=_reply(CLEAN + "\n- That's 4,978 feet up.")),
        respx.MockResponse(json=_reply(CLEAN)),
    ]
    b = api.post(f"/sites/{site_id}/brief").json()
    assert b["attempts"] == 2 and b["removed_numbers"] == []
    retry = json.loads(chat.calls[1].request.content)["messages"][-1]["content"]
    assert "4,978" in retry


def test_numbers_that_survive_the_retry_are_removed(api, upstream, site_id):  # noqa: F811
    CLEAN = clean_brief(api, site_id)
    bad = CLEAN + "\n- Expect 12 inches of snow."
    upstream.post(f"{OLLAMA}/api/chat").respond(json=_reply(bad))
    b = api.post(f"/sites/{site_id}/brief").json()
    assert b["removed_numbers"] == ["12"]
    assert "[number removed] inches" in b["markdown"]
    allowed = brief.allowed_values(b["facts"])
    assert brief.unverified(b["markdown"], allowed) == []


def test_thinking_tags_are_stripped(api, upstream, site_id):  # noqa: F811
    CLEAN = clean_brief(api, site_id)
    upstream.post(f"{OLLAMA}/api/chat").respond(
        json=_reply("<think>maybe 999 feet?</think>\n" + CLEAN)
    )
    b = api.post(f"/sites/{site_id}/brief").json()
    assert "999" not in b["markdown"] and b["removed_numbers"] == []


def test_ollama_not_running_is_a_clear_503(api, upstream, site_id):  # noqa: F811
    import httpx

    upstream.get(f"{OLLAMA}/api/tags").mock(side_effect=httpx.ConnectError("refused"))
    res = api.post(f"/sites/{site_id}/brief")
    assert res.status_code == 503
    assert "ollama serve" in res.json()["detail"]


def test_brief_works_again_when_placed_solar_is_cached(api, upstream, site_id):  # noqa: F811
    CLEAN = clean_brief(api, site_id)
    upstream.post(f"{OLLAMA}/api/chat").respond(json=_reply(CLEAN))
    assert api.post(f"/sites/{site_id}/brief").status_code == 200
    second = api.post(f"/sites/{site_id}/brief")  # placed-kW PVWatts now comes from the cache
    assert second.status_code == 200
    assert any(f.startswith("Planned solar: 4 kW, about") for f in second.json()["facts"])


def test_every_block_type_has_a_name_in_the_brief():
    from typing import get_args

    from app.brief import BLOCK_NAMES
    from app.models import BlockType

    assert set(get_args(BlockType)) == set(BLOCK_NAMES)


def test_the_brief_reads_the_layout_built_on_the_land(api, upstream, site_id):  # noqa: F811
    api.put(
        f"/sites/{site_id}/layout?frame=land",
        json={"blocks": [{"id": "h", "type": "house", "position": [0, 0, 0]}]},
    )
    chat = upstream.post(f"{OLLAMA}/api/chat").respond(json=_reply("## Summary\nA site."))
    api.post(f"/sites/{site_id}/brief")
    facts = json.loads(chat.calls[0].request.content)["messages"][1]["content"]
    assert "Planned layout: 1 house" in facts  # what the report shows, not the scan layout


def test_no_model_answers_before_any_data_is_fetched(api, upstream, settings):  # noqa: F811
    upstream.get(f"{OLLAMA}/api/tags").mock(side_effect=httpx.ConnectError("down"))
    sid = api.post("/sites", json={"name": "x", "lat": LAT, "lon": LON}).json()["id"]
    res = api.post(f"/sites/{sid}/brief")
    assert res.status_code == 503 and "Ollama" in res.json()["detail"]
    assert upstream["usgs"].call_count == 0


def test_the_site_name_and_sign_flips_dont_pass_the_number_check():
    facts = ["Site name: Lot 9999", "Average daily low: -8 °C"]
    allowed = brief.allowed_values(facts)
    assert brief.unverified("Lot 9999 has lows of 8 °C", allowed) == ["9999", "8"]
    assert brief.unverified("lows of -8 °C", allowed) == []


def test_flood_zone_d_is_not_studied_and_no_map_is_unknown():
    from app.brief import flood_fact
    from app.models import Hazards

    d = flood_fact(Hazards(flood_zone="D", in_sfha=False))
    assert "not studied" in d and "outside" not in d
    assert flood_fact(Hazards(flood_zone=None)) == (
        "FEMA flood zone: unknown (no FEMA flood map here)"
    )
    assert "inside the 100-year" in flood_fact(Hazards(flood_zone="AE", in_sfha=True))
    shaded = Hazards(flood_zone="X", flood_zone_subtype="0.2 PCT ANNUAL CHANCE FLOOD HAZARD")
    assert "500-year floodplain (0.2% annual chance)" in flood_fact(shaded)


def test_redacting_a_number_leaves_decimals_that_start_with_it():
    assert brief.redact("12 cows on 12.9 acres", ["12"]) == "[number removed] cows on 12.9 acres"


def test_hazard_judgments_are_caught_but_the_facts_own_words_are_not():
    facts = [
        "Hazards: annual wildfire burn probability 0.59% (source: USFS)",
        "Definition: hydrologic soil group C means slow infiltration when wet: moderately high "
        "runoff potential (USDA NRCS)",
    ]
    text = (
        "Low Wildfire Probability at 0.59%. The flood risk is minimal. Moderate seismic zone. "
        "The soil has moderately high runoff potential."
    )
    found = brief.judgments(text, facts)
    assert found == ["Low Wildfire", "flood risk is minimal", "Moderate seismic"]
    fixed = brief.unjudge(text, found)
    assert fixed.startswith("Wildfire Probability at 0.59%. The flood risk is as the data shows.")
    assert "moderately high runoff potential" in fixed


def test_a_sum_written_as_a_percentage_and_the_sites_own_name():
    facts = ["Soil component A (35% of the map unit)", "Soil component B (30% of the map unit)",
             "Heating degree days, base 65 °F"]  # fmt: skip
    allowed, pct = brief.allowed_values(facts), brief.percents(facts)
    assert brief.unverified("Together 65% of the map unit.", allowed, "", pct) == ["65"]
    assert brief.unverified("Base 65 °F; 35% of it.", allowed, "", pct) == []
    assert brief.unverified("Lot 42 sits high.", allowed, "Lot 42", pct) == []


def test_technical_notes_become_plain_and_small_chances_stay_above_zero():
    from app.models import Sourced

    why = "NREL DEMO_KEY rate limit reached; add a free NREL_API_KEY to .env"
    s = Sourced(value=None, source="NREL", retrieved_at="now", note=why)
    assert brief._unknown("Solar", s) == "Solar: unknown (the data source didn't answer this time)"
    land = Sourced(value=None, source="FEMA", retrieved_at="now", note="No FEMA flood map here")
    assert brief._unknown("Flood", land) == "Flood: unknown (No FEMA flood map here)"
    assert brief._pct(0.0041) == "0.0041" and brief._pct(0.594) == "0.59" and brief._pct(0) == "0"


def test_worked_out_fractions_are_caught():
    text = "Two-thirds of the map unit is group C; half of the land drains well."
    assert brief.worked_out(text, ["Soil A (35% of the map unit)"]) == ["Two-thirds", "half of the"]
    assert brief.worked_out("Half of the site is flat.", ["Half of the site is flat"]) == []


def test_radon_and_the_grounds_freezing_reach_the_facts():
    from types import SimpleNamespace

    from app.adapters.base import sourced
    from app.models import (
        Frost,
        FrostReportSite,
        FrostReportWinter,
        Radon,
        SoilFrost,
        SoilFrostStation,
        SoilFrostWinter,
    )

    ws = [SoilFrostWinter(winter=y, frozen_to_in=20, not_to_in=40) for y in (2022, 2023)]
    ws.append(SoilFrostWinter(winter=2024, frozen_to_in=40, not_to_in=None))
    high = SoilFrostStation(
        triplet="1:MN:SNTL", name="High", network="SNOTEL", distance_km=5,
        elevation_m=900, depths_in=[2, 4, 8, 20, 40], winters=ws,
    )  # fmt: skip
    near = high.model_copy(update={"name": "Crescent Lake #1", "network": "SCAN",
                                   "distance_km": 0.6, "elevation_m": 296})  # fmt: skip
    data = SimpleNamespace(
        elevation_m=sourced(290.0, "USGS"),
        radon=sourced(Radon(zone=1, county="Sherburne County", state="MN"), "EPA"),
        frost=sourced(
            Frost(
                station="St Cloud Rgnl Ap, MN",
                distance_km=15.8,
                design_afi_f_days=2728,
                code_depth_ft=3.5,
                code_zone="Zone II",
                code_county="Sherburne County, MN",
                code_rule="Minnesota Rules 1303.1600",
            ),
            "NOAA",
        ),  # fmt: skip
        soil_frost=sourced(
            SoilFrost(
                stations=[high, near],
                reports=FrostReportSite(
                    nws_id="X",
                    name="Rogers 4wsw",
                    state="MN",
                    distance_km=37.4,
                    median_peak_in=16.5,
                    winters=[FrostReportWinter(winter=2010, peak_in=24, reports=12)],
                ),
            ),
            "NRCS",
        ),  # fmt: skip
    )
    facts = brief.winter_facts(data)
    text = "\n".join(facts)
    assert "Radon: EPA zone 1 for Sherburne County, MN" in text and "test every home" in text
    assert "2728 °F-days, the 100-year winter at the St Cloud Rgnl Ap, MN weather station" in text
    assert "minimum footing depth of 3.5 ft (Zone II) in Sherburne County, MN" in text
    # The station near the site's height, not the nearer-listed one 600 m above it.
    assert "Crescent Lake #1 SCAN station, 0.6 km away" in text and "High SNOTEL" not in text
    assert "between 20 and 40 in in 2 of 3 winters" in text
    assert "16.5 in in a middling winter, 24 in at most" in text
    # Old saved data has no frost fields: the frost line is still said to be local.
    old = SimpleNamespace(elevation_m=data.elevation_m, radon=data.radon, frost=None,
                          soil_frost=None)  # fmt: skip
    assert brief.winter_facts(old)[-1].startswith("Frost line for footings: set by the town")
