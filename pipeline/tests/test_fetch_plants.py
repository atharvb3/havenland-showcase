"""The plant list builder against recorded USDA PLANTS answers (Gambel oak, QUGA).

Run: api\.venv\Scripts\python -m pytest pipeline\tests
"""

import json
import sys
from pathlib import Path

import httpx
import respx

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import fetch_plants as f  # noqa: E402

FIX = Path(__file__).parent / "fixtures"
CHARS = json.loads((FIX / "plants_quga_characteristics.json").read_text(encoding="utf-8"))
PROFILE = json.loads((FIX / "plants_quga_profile.json").read_text(encoding="utf-8"))
ITEM = {
    "id": 70265, "symbol": "QUGA", "isSynonym": False, "commonName": "Gambel oak",
    "scientificNameWithoutAuthor": "Quercus gambelii", "familyName": "Fagaceae",
}  # fmt: skip


def test_a_plants_row_from_its_characteristics_and_profile():
    row = f.record(ITEM, CHARS, PROFILE)
    assert row["scientific"] == "Quercus gambelii" and row["native_l48"] is True
    assert row["min_temp_f"] == -43 and row["frost_free_days_min"] == 120
    assert (row["precip_min_in"], row["precip_max_in"]) == (10, 24)
    assert row["height_ft"] == 40 and row["drought"] == "Low" and row["shade"] == "High"
    assert set(row["habits"]) == {"Shrub", "Tree"}


@respx.mock
def test_fetch_all_skips_synonyms_and_reads_each_plant():
    respx.get(f"{f.API}/characteristicSearchResults").respond(
        json=[ITEM, {**ITEM, "id": 1, "symbol": "QUGA2", "isSynonym": True}]
    )
    respx.get(f"{f.API}/PlantCharacteristics/70265").respond(json=CHARS)
    respx.get(f"{f.API}/PlantProfile").respond(json=PROFILE)
    with httpx.Client() as client:
        rows = f.fetch_all(client, pause=0)
    assert [r["symbol"] for r in rows] == ["QUGA"]
