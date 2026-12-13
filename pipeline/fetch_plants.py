"""Runs in: PowerShell or WSL2, with the API's venv:

    api\\.venv\\Scripts\\python pipeline\\fetch_plants.py

Builds data/plants.json: every plant the USDA PLANTS Database has growing characteristics for
(about 2,200 conservation and landscape plants), with what a planting plan needs: the coldest
temperature it takes, its rainfall range, the shortest frost-free season it needs, drought and
shade tolerance, water use, mature height, growth habit, and whether it's native to the lower
48 states. The API's /plants endpoint filters it against a site's climate.

Data: USDA NRCS PLANTS Database (plants.usda.gov), a US government work in the public domain.
Free; about 4,400 small requests, sent a few a second (~20 minutes). Re-run yearly.
"""

import argparse
import json
import sys
import time
from datetime import UTC, datetime
from pathlib import Path

import httpx

ROOT = Path(__file__).resolve().parents[1]
API = "https://plantsservices.sc.egov.usda.gov/api"
SOURCE = "USDA NRCS PLANTS Database (plants.usda.gov), characteristics data"
USER_AGENT = "Havenland/0.0 (Site Lens v0 prototype; local, non-commercial)"
PAUSE_S = 0.2

# PLANTS characteristic name -> our field, and how to read it.
NUMBERS = {
    "Temperature, Minimum (°F)": "min_temp_f",
    "Precipitation, Minimum": "precip_min_in",
    "Precipitation, Maximum": "precip_max_in",
    "Frost Free Days, Minimum": "frost_free_days_min",
    "Height, Mature (feet)": "height_ft",
    "pH, Minimum": "ph_min",
    "pH, Maximum": "ph_max",
    "Root Depth, Minimum (inches)": "root_depth_in",
}
WORDS = {
    "Drought Tolerance": "drought",
    "Moisture Use": "water_use",
    "Shade Tolerance": "shade",
    "Growth Rate": "growth_rate",
    "Fire Resistant": "fire_resistant",
    "Toxicity": "toxicity",
    "Bloom Period": "bloom",
    "Flower Color": "flower_color",
    "Lifespan": "lifespan",
}


def plain(name: str | None) -> str:
    """PLANTS wraps scientific names in <i> tags."""
    return (name or "").replace("<i>", "").replace("</i>", "").strip()


def number(v) -> float | None:
    try:
        return float(str(v).strip())
    except (TypeError, ValueError):
        return None


def record(item: dict, chars: list[dict], profile: dict) -> dict:
    """One plant's row from the search item, its characteristics and its profile."""
    out: dict = {
        "symbol": item["symbol"],
        "name": item.get("commonName") or None,
        "scientific": plain(item.get("scientificNameWithoutAuthor") or item.get("scientificName")),
        "family": item.get("familyName") or None,
        "habits": profile.get("GrowthHabits") or [],
        "durations": profile.get("Durations") or [],
        "native_l48": any(
            s.get("Region") == "L48" and s.get("Status") == "N"
            for s in profile.get("NativeStatuses") or []
        ),
    }
    for c in chars:
        if c.get("CultivarName"):
            continue  # the species' own row, not a cultivar's
        key = c.get("PlantCharacteristicName")
        val = c.get("PlantCharacteristicValue")
        if key in NUMBERS:
            out[NUMBERS[key]] = number(val)
        elif key in WORDS and val not in (None, ""):
            out[WORDS[key]] = str(val).strip()
    return out


def fetch_all(client: httpx.Client, limit: int | None = None, pause: float = PAUSE_S) -> list[dict]:
    items = client.get(f"{API}/characteristicSearchResults").raise_for_status().json()
    items = [i for i in items if not i.get("isSynonym")][:limit]
    rows = []
    for n, item in enumerate(items, 1):
        for attempt in range(3):
            try:
                chars = client.get(f"{API}/PlantCharacteristics/{item['id']}").raise_for_status()
                prof = client.get(f"{API}/PlantProfile", params={"symbol": item["symbol"]})
                rows.append(record(item, chars.json(), prof.raise_for_status().json()))
                break
            except (httpx.HTTPError, ValueError) as err:
                if attempt == 2:
                    print(f"  skipped {item['symbol']}: {err}", flush=True)
                time.sleep(2 + attempt * 3)
        if n % 200 == 0:
            print(f"  {n}/{len(items)}", flush=True)
        time.sleep(pause)
    return rows


def main(argv: list[str] | None = None) -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawTextHelpFormatter)
    ap.add_argument("--limit", type=int, default=None, help="only the first N plants (a test run)")
    args = ap.parse_args(argv)
    out = ROOT / "data" / "plants.json"
    with httpx.Client(headers={"User-Agent": USER_AGENT}, timeout=60) as client:
        rows = fetch_all(client, args.limit)
    out.parent.mkdir(parents=True, exist_ok=True)
    doc = {
        "source": SOURCE,
        "retrieved_at": datetime.now(UTC).isoformat(timespec="seconds"),
        "plants": rows,
    }
    tmp = out.with_suffix(".part")
    tmp.write_text(json.dumps(doc, ensure_ascii=False), encoding="utf-8")
    tmp.replace(out)
    print(f"Done: {len(rows):,} plants, {out.stat().st_size / 1e6:.1f} MB -> {out}")


if __name__ == "__main__":
    sys.exit(main())
