"""Plants for a site's climate, from a small table in data/plants.json's format (rows as
pipeline/fetch_plants.py writes them from USDA PLANTS)."""

import shutil

import pytest
from fastapi.testclient import TestClient

from app.main import create_app
from tests.conftest import FIXTURES


@pytest.fixture
def api(settings):
    with TestClient(create_app(settings)) as c:
        yield c, settings


def test_matches_cold_season_and_rain(api):
    client, settings = api
    shutil.copy(FIXTURES / "plants_small.json", settings.data_dir / "plants.json")
    # Prescott-like: coldest night 4 °F, 150 frost-free days, 18 in of rain.
    body = client.get(
        "/plants", params={"min_temp_f": 4, "frost_free_days": 150, "precip_in": 18}
    ).json()
    assert body["status"] == "ok" and body["total"] == 6
    syms = [p["symbol"] for p in body["plants"]]
    # The orange is too tender, the cold-unknown shrub is left out (never guessed).
    assert "CITR" not in syms and "NOCO" not in syms
    # The willow wants 30 in: listed, needing water. Natives on the rain first, drought-hardy first.
    assert syms == ["BOGR2", "ABBA", "QUGA", "SALIX"]  # ties by name
    by = {p["symbol"]: p for p in body["plants"]}
    assert by["BOGR2"]["on_rain"] is True and by["SALIX"]["on_rain"] is False
    assert body["suited"] == 4 and body["source"].startswith("USDA NRCS PLANTS")
    # A wetter site drowns the dryland plants; a habit narrows it.
    wet = client.get("/plants", params={"min_temp_f": 4, "precip_in": 40}).json()
    assert [p["symbol"] for p in wet["plants"]] == ["ABBA", "SALIX"]
    trees = client.get("/plants", params={"min_temp_f": 4, "habit": "Tree"}).json()
    assert {p["symbol"] for p in trees["plants"]} == {"QUGA", "ABBA"}


def test_unknown_until_the_list_is_built(api):
    client, _ = api
    body = client.get("/plants", params={"min_temp_f": 4}).json()
    assert body["status"] == "unknown" and "fetch_plants.py" in body["note"]
    assert body["plants"] == []
