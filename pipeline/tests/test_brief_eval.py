"""The brief test's own checks, on made-up briefs (no model, no network)."""

import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import brief_eval  # noqa: E402

FACTS = [
    "Site name: Eval Kerr County TX",
    "Elevation: 1633.2 m (source: USGS)",
    "Hazards: FEMA flood zone AE, inside the 100-year floodplain; annual wildfire burn "
    "probability 0.59%",
    "Solar for a 10 kW fixed array: 17,485 kWh per year",
]


def test_numbers_not_in_the_facts_are_caught():
    brief = "1. Elevation 1,633.2 m.\n2. Solar 17485 kWh a year over 40 acres, 0.59%."
    assert brief_eval.check_numbers(brief, FACTS, "Eval Kerr County TX") == ["40"]


def test_hazard_judgments_strict_and_broad():
    brief = "Wildfire risk is low here. A moderate seismic setting. Zoning is unknown."
    f = brief_eval.judge(brief, FACTS, "x")
    assert any("low" in p for p in f["hazard_judgments_strict"])
    assert len(f["hazard_judgments_broad"]) > len(f["hazard_judgments_strict"])


def test_a_flood_claim_the_facts_contradict():
    assert brief_eval.check_flood("The land sits outside the floodplain.", FACTS)
    x = ["Hazards: FEMA flood zone X, outside the 100- and 500-year floodplains"]
    assert brief_eval.check_flood("It is inside the 100-year floodplain.", x)
    assert not brief_eval.check_flood("It is outside the floodplain on FEMA's map.", x)


def test_verify_items_names_and_status_text():
    brief = "Verify water rights, zoning, septic, wildfire, flood and road access. Mr. Smith"
    f = brief_eval.judge(brief, FACTS, "x")
    assert f["verify_missing"] == [] and f["names"]
    f = brief_eval.judge("The API key hit a rate limit.", FACTS, "x")
    assert f["status_text"] == ["api key", "rate limit"] and "septic" in f["verify_missing"]


def test_the_site_list_is_well_formed():
    sites = json.loads(brief_eval.SITES.read_text(encoding="utf-8"))
    assert len(sites) == 30 and len({s["name"] for s in sites}) == 30
    assert all(-125 < s["lon"] < -66 and 24 < s["lat"] < 50 for s in sites)
    assert not any(brief_eval.numbers(s["name"]) for s in sites)  # no digits in a name
