"""How much of each vegetable to plant per person, from University of Missouri Extension's
Vegetable Planting Calendar (G6201, Table 1, "Planning and planting guides").

For each crop the table gives the approximate amount to plant per person, for fresh use and for
processing (canning, freezing, storing), as feet of row or as a count of plants, hills, crowns or
slips; the distance between rows (hand-cultivated) and between plants in the row; and the days
from planting to harvest. The page is read once into data/ and refreshed yearly; it's passed on
as the table gives it (ranges stay ranges, blanks stay unknown).
"""

import html
import re
import time
from datetime import UTC, datetime
from typing import Literal

import httpx

from app.adapters.base import USER_AGENT, AdapterError, check
from app.config import Settings
from app.models import Model

SOURCE = "University of Missouri Extension, Vegetable Planting Calendar (G6201), Table 1"
URL = "https://extension.missouri.edu/publications/g6201/2"
MAX_AGE_S = 365 * 86400
UNITS = ("plants", "hills", "crowns", "slips")
SEASONS = {"cool": "cool", "warm": "warm", "perennial": "perennial"}

Season = Literal["cool", "warm", "perennial"]
Unit = Literal["feet", "plants", "hills", "crowns", "slips"]


class Amount(Model):
    lo: float
    hi: float
    unit: Unit


class GuideCrop(Model):
    crop: str
    season: Season
    fresh: Amount | None = None
    processing: Amount | None = None
    # Inches: between rows (hand-cultivated), between plants (or hills) in the row.
    row_in: float | None = None
    plant_in: float | None = None
    # Days from planting to harvest; perennials give years to the first harvest instead.
    days_lo: float | None = None
    days_hi: float | None = None
    years: float | None = None


class GardenGuide(Model):
    status: str  # "ok" or "unknown"
    source: str
    url: str
    retrieved_at: str | None = None
    note: str | None = None
    crops: list[GuideCrop] = []


_NUM = r"(\d+(?:\.\d+)?)"


def _cells(row: str) -> list[str]:
    """A row's cells, a merged cell repeated across the columns it spans."""
    out = []
    for attrs, c in re.findall(r"<t[dh]([^>]*)>(.*?)</t[dh]>", row, re.S):
        text = html.unescape(re.sub(r"<[^>]+>", "", c)).replace("\xa0", " ")
        span = re.search(r'colspan="(\d+)"', attrs)
        out += [" ".join(text.split())] * (int(span.group(1)) if span else 1)
    return out


def _range(text: str) -> tuple[float, float] | None:
    """ "5–10", "100–120", "150" → (lo, hi); a blank or a dash → None."""
    nums = [float(n) for n in re.findall(_NUM, text)]
    if not nums:
        return None
    return nums[0], nums[1] if len(nums) > 1 else nums[0]


def _amount(text: str) -> Amount | None:
    r = _range(text)
    if r is None:
        return None
    unit = next((u for u in UNITS if u in text.lower()), "feet")
    return Amount(lo=r[0], hi=r[1], unit=unit)


def _inches(text: str) -> float | None:
    r = _range(text)
    return r[0] if r else None


def parse(page: str) -> list[GuideCrop]:
    """The crops in the page's planting table, in its order, with their season."""
    m = re.search(r"<table.*?</table>", page, re.S)
    if not m:
        return []
    season: Season | None = None
    crops: list[GuideCrop] = []
    for row in re.findall(r"<tr[^>]*>(.*?)</tr>", m.group(0), re.S):
        cells = _cells(row)
        if len(set(cells)) == 1:
            head = cells[0].lower()
            season = next((s for k, s in SEASONS.items() if head.startswith(k)), season)
            continue
        if season is None or len(cells) < 10 or not cells[0] or "vegetable" in cells[0].lower():
            continue
        name, fresh, proc, _oz, _g, row_hand, _row_field, plant, _depth, days = cells[:10]
        crop = GuideCrop(
            crop=name,
            season=season,
            fresh=_amount(fresh),
            processing=_amount(proc),
            row_in=_inches(row_hand),
            plant_in=_inches(plant),
        )
        d = _range(days)
        if d and "year" in days.lower():
            crop.years = d[0]
        elif d:
            crop.days_lo, crop.days_hi = d
        crops.append(crop)
    return crops


async def garden_guide(client: httpx.AsyncClient, settings: Settings) -> GardenGuide:
    """The guide's crops, read from data/ (downloaded once a year); "unknown" if unreachable."""
    path = settings.data_dir / "garden_guide_g6201.html"
    try:
        if not path.exists() or time.time() - path.stat().st_mtime > MAX_AGE_S:
            res = await client.get(URL, headers={"User-Agent": USER_AGENT}, timeout=30)
            path.write_bytes(check(res, "MU Extension").content)
    except (AdapterError, httpx.HTTPError, OSError) as err:
        if not path.exists():
            return GardenGuide(status="unknown", source=SOURCE, url=URL, note=str(err))
    page = path.read_bytes().decode("utf-8", errors="replace")
    crops = parse(page)
    retrieved = datetime.fromtimestamp(path.stat().st_mtime, UTC).isoformat(timespec="seconds")
    if not crops:
        return GardenGuide(
            status="unknown",
            source=SOURCE,
            url=URL,
            retrieved_at=retrieved,
            note="The guide's page no longer has its planting table where it was",
        )
    return GardenGuide(status="ok", source=SOURCE, url=URL, retrieved_at=retrieved, crops=crops)
