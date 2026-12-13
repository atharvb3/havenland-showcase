"""Plants that suit a site's climate, from the USDA PLANTS characteristics table that
pipeline/fetch_plants.py keeps in data/plants.json.

A plant suits the site when each of these that's known holds:

- it takes the site's cold: its minimum temperature is at or below the site's average yearly
  coldest night (the NOAA normals behind the hardiness zone);
- the season is long enough: its minimum frost-free days are within the site's;
- the site isn't wetter than its rainfall range allows.

Where the site's rain is under the plant's minimum, it's listed as needing water (it can be
grown with irrigation). A plant missing its cold tolerance is left out: we don't guess.
"""

import json
from pathlib import Path

from pydantic import Field

from app.models import Model

HABITS = ("Tree", "Shrub", "Subshrub", "Forb/herb", "Graminoid", "Vine")
MAX_LISTED = 400
_cache: dict[Path, tuple[float, dict]] = {}


class Plant(Model):
    symbol: str
    name: str | None = None
    scientific: str
    habits: list[str] = Field(default=[])
    native_l48: bool = False
    min_temp_f: float
    frost_free_days_min: float | None = None
    precip_min_in: float | None = None
    precip_max_in: float | None = None
    height_ft: float | None = None
    drought: str | None = None
    water_use: str | None = None
    shade: str | None = None
    growth_rate: str | None = None
    fire_resistant: str | None = None
    toxicity: str | None = None
    bloom: str | None = None
    # Whether the site's yearly rain meets the plant's minimum; None when either is unknown.
    on_rain: bool | None = None


class PlantList(Model):
    status: str  # "ok" or "unknown"
    source: str
    retrieved_at: str | None = None
    note: str | None = None
    # What the list was matched against.
    min_temp_f: float
    frost_free_days: float | None = None
    precip_in: float | None = None
    # Plants in the table, and those that suit (before the listing limit).
    total: int = 0
    suited: int = 0
    plants: list[Plant] = Field(default=[])


def load(data_dir: Path) -> dict | None:
    path = data_dir / "plants.json"
    if not path.exists():
        return None
    mtime = path.stat().st_mtime
    hit = _cache.get(path)
    if not hit or hit[0] != mtime:
        hit = (mtime, json.loads(path.read_text(encoding="utf-8")))
        _cache[path] = hit
    return hit[1]


DROUGHT_RANK = {"High": 0, "Medium": 1, "Low": 2, "None": 3}


def plants_for(
    data_dir: Path,
    min_temp_f: float,
    frost_free_days: float | None,
    precip_in: float | None,
    habit: str | None = None,
    native_only: bool = False,
) -> PlantList:
    doc = load(data_dir)
    base = {"min_temp_f": min_temp_f, "frost_free_days": frost_free_days, "precip_in": precip_in}
    if not doc:
        return PlantList(
            status="unknown",
            source="USDA NRCS PLANTS Database",
            note="The plant list isn't built on this machine: run pipeline/fetch_plants.py",
            **base,
        )
    rows = doc.get("plants") or []
    suited: list[Plant] = []
    for p in rows:
        cold = p.get("min_temp_f")
        if cold is None or cold > min_temp_f:
            continue
        ffd = p.get("frost_free_days_min")
        if frost_free_days is not None and ffd is not None and ffd > frost_free_days:
            continue
        wet = p.get("precip_max_in")
        if precip_in is not None and wet is not None and precip_in > wet:
            continue
        if habit and habit not in (p.get("habits") or []):
            continue
        if native_only and not p.get("native_l48"):
            continue
        dry = p.get("precip_min_in")
        on_rain = None if precip_in is None or dry is None else precip_in >= dry
        suited.append(
            Plant(**{k: v for k, v in p.items() if k in Plant.model_fields}, on_rain=on_rain)
        )
    # Natives first, then those that live on the rain, then the most drought tolerant.
    suited.sort(
        key=lambda x: (
            not x.native_l48,
            x.on_rain is not True,
            DROUGHT_RANK.get(x.drought or "", 4),
            (x.name or x.scientific).lower(),
        )
    )
    return PlantList(
        status="ok",
        source=doc.get("source") or "USDA NRCS PLANTS Database",
        retrieved_at=doc.get("retrieved_at"),
        total=len(rows),
        suited=len(suited),
        plants=suited[:MAX_LISTED],
        **base,
    )
