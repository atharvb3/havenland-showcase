import json
from pathlib import Path

import httpx
import pytest

from app.config import Settings

FIXTURES = Path(__file__).parent / "fixtures"

# Prescott, AZ: the point every recorded fixture was captured at.
LAT, LON = 34.62, -112.31

PLACES_TSV = (
    "Prescott Valley, AZ\t34.61002\t-112.31572\t42197\n"
    "Prescott, AZ\t34.54002\t-112.4685\t45827\n"
    "Phoenix, AZ\t33.44838\t-112.07404\t1608139\n"
)


def fixture_json(name: str):
    return json.loads((FIXTURES / name).read_text(encoding="utf-8"))


def fixture_bytes(name: str) -> bytes:
    return (FIXTURES / name).read_bytes()


@pytest.fixture
def settings(tmp_path: Path) -> Settings:
    (tmp_path / "places.tsv").write_text(PLACES_TSV, encoding="utf-8")
    return Settings(data_dir=tmp_path, nrel_api_key="", opentopo_api_key="", cors_origins=[])


@pytest.fixture
async def client():
    async with httpx.AsyncClient() as c:
        yield c
