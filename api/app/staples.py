"""Staple foods for the food check: what a person eats in a year, and what a hen, an animal or a
bushel gives, each with its source and date.

- **Per person per year:** USDA Economic Research Service, Food Availability (Per Capita) Data
  System (ers.usda.gov/data-products/food-availability-per-capita-data-system). Its CSVs are read
  once into data/ and refreshed yearly; the latest year with a value is used. "Availability" is
  what reaches the market per person, before waste at home: more than is eaten.
- **What it takes to grow it:** published figures, each kept with its report and date:
  - USDA NASS, Chickens and Eggs 2025 Summary (February 2026): 288 eggs per layer a year;
  - USDA NASS, Livestock Slaughter 2025 Summary (April 2026): federally inspected 2025 average
    dressed weights, cattle 878 lb, hogs 215 lb, sheep and lambs 61 lb;
  - USDA NASS, Poultry Slaughter 2025 Summary (February 2026): young chickens (broilers) 5.01 lb
    ready-to-cook each (48.0 billion lb certified from 9.58 billion birds; 6.62 lb live);
  - USDA ERS, Weights, Measures, and Conversion Factors (AH-697, 1992): 2.252 bushels of wheat
    make 100 lb of white flour; a bushel of wheat is 60 lb;
  - Penn State Extension, Dairy Goat Production, Table 2 (2019 DHIR data): milk per lactation,
    Alpine 2,715 lb, Nubian 2,018 lb, Nigerian Dwarf 795 lb.
  These are commercial and recorded-herd averages: a homestead's are usually lower, and the
  page says so.
"""

import csv
import io
import time
from datetime import UTC, datetime

import httpx

from app.adapters.base import USER_AGENT, AdapterError, check
from app.config import Settings
from app.models import Model

ERS = "USDA ERS, Food Availability (Per Capita) Data System"
ERS_PAGE = "https://www.ers.usda.gov/data-products/food-availability-per-capita-data-system"
MAX_AGE_S = 365 * 86400

# (food, unit, CSV, commodity, attribute)
PER_PERSON = [
    ("Wheat flour", "lb", "media/5353/grains.csv", "Wheat flour: Supply and use",
     "Food availability-Per capita availability-Pounds"),
    ("Eggs", "eggs", "media/5333/eggs.csv", "Eggs: Per capita availability",
     "Total-Farm weight-Number-Per capita-Number"),
    ("Beef", "lb carcass", "media/5361/red-meat-beef-veal-pork-lamb-and-mutton.csv",
     "Beef: Supply and use - carcass weight",
     "Food availability-Per capita availability-Carcass-Pounds"),
    ("Pork", "lb carcass", "media/5361/red-meat-beef-veal-pork-lamb-and-mutton.csv",
     "Pork: Supply and use - carcass weight",
     "Food availability-Per capita availability-Carcass-Pounds"),
    ("Lamb and mutton", "lb carcass", "media/5361/red-meat-beef-veal-pork-lamb-and-mutton.csv",
     "Lamb: Supply and use - carcass weight",
     "Food availability-Per capita availability-Carcass-Pounds"),
    ("Chicken", "lb carcass", "media/5359/poultry-chicken-and-turkey.csv",
     "Total chicken: Supply and use", "Food availability-Per capita availability-Carcass-Pounds"),
    ("Milk to drink", "lb", "media/5329/dairy-fluid-milk.csv",
     "Fluid milk: Per capita availability, pounds",
     "Total beverage fluid milk availability-Pounds"),
]  # fmt: skip

NASS_EGGS = "USDA NASS, Chickens and Eggs 2025 Summary (February 2026)"
NASS_SLAUGHTER = "USDA NASS, Livestock Slaughter 2025 Summary (April 2026)"
NASS_POULTRY = "USDA NASS, Poultry Slaughter 2025 Summary (February 2026)"
AH697 = (
    "USDA ERS, Weights, Measures, and Conversion Factors for Agricultural Commodities "
    "(AH-697, 1992)"
)
PSU_GOATS = "Penn State Extension, Dairy Goat Production, Table 2 (2019 DHIR data)"

YIELDS = [
    ("eggs_per_hen", 288, "eggs a year per laying hen", "commercial flocks, 2025", NASS_EGGS,
     "https://esmis.nal.usda.gov/sites/default/release-files/795778/ckegan26.pdf"),
    ("beef_per_steer", 878, "lb dressed (carcass) per head, cattle",
     "federally inspected, 2025 average", NASS_SLAUGHTER,
     "https://esmis.nal.usda.gov/sites/default/release-files/795870/lsan0426.txt"),
    ("pork_per_hog", 215, "lb dressed (carcass) per hog", "federally inspected, 2025 average",
     NASS_SLAUGHTER, "https://esmis.nal.usda.gov/sites/default/release-files/795870/lsan0426.txt"),
    ("lamb_per_sheep", 61, "lb dressed (carcass) per sheep or lamb",
     "federally inspected, 2025 average", NASS_SLAUGHTER,
     "https://esmis.nal.usda.gov/sites/default/release-files/795870/lsan0426.txt"),
    # 48,006,482 thousand lb certified ready-to-cook ÷ 9,579,797 thousand young chickens.
    ("chicken_per_bird", 5.01, "lb ready-to-cook per young chicken (broiler)",
     "federally inspected, 2025", NASS_POULTRY,
     "https://esmis.nal.usda.gov/sites/default/release-files/795797/pslaan26.txt"),
    ("wheat_bu_per_100lb_flour", 2.252, "bushels of wheat per 100 lb of white flour",
     "milling conversion", AH697, "https://ageconsearch.umn.edu/record/330082/files/ah697.pdf"),
    ("wheat_lb_per_bu", 60, "lb per bushel of wheat", "standard weight", AH697,
     "https://ageconsearch.umn.edu/record/330082/files/ah697.pdf"),
    ("milk_nubian", 2018, "lb of milk per lactation, Nubian goat", "recorded herds, 2019",
     PSU_GOATS, "https://extension.psu.edu/dairy-goat-production"),
    ("milk_alpine", 2715, "lb of milk per lactation, Alpine goat", "recorded herds, 2019",
     PSU_GOATS, "https://extension.psu.edu/dairy-goat-production"),
    ("milk_nigerian_dwarf", 795, "lb of milk per lactation, Nigerian Dwarf goat",
     "recorded herds, 2019", PSU_GOATS, "https://extension.psu.edu/dairy-goat-production"),
]  # fmt: skip


class PerPerson(Model):
    food: str
    amount: float | None  # None: the file had no value
    unit: str
    year: int | None
    source: str
    url: str


class Yield(Model):
    key: str
    amount: float
    unit: str
    basis: str  # what kind of average it is
    source: str
    url: str


class Staples(Model):
    per_person: list[PerPerson]
    yields: list[Yield]
    retrieved_at: str
    note: str


def latest(text: str, commodity: str, attribute: str) -> tuple[int, float] | None:
    """The latest year with a number for this commodity and attribute (names compared without
    surrounding spaces: ERS's attribute names sometimes end in one)."""
    best = None
    for r in csv.DictReader(io.StringIO(text)):
        if (r.get("Commodity") or "").strip() != commodity:
            continue
        if (r.get("Attribute") or "").strip() != attribute:
            continue
        try:
            year, value = int(r["Year"]), float(r["Value"])
        except (KeyError, TypeError, ValueError):
            continue  # "NA" and blanks are missing, not zero
        if best is None or year > best[0]:
            best = (year, value)
    return best


async def _csv(client: httpx.AsyncClient, settings: Settings, path: str) -> str:
    local = settings.data_dir / "ers" / path.replace("/", "_")
    if not local.exists() or time.time() - local.stat().st_mtime > MAX_AGE_S:
        res = check(
            await client.get(f"https://www.ers.usda.gov/{path}", timeout=60,
                             headers={"User-Agent": USER_AGENT}),
            "USDA ERS",
        )  # fmt: skip
        local.parent.mkdir(parents=True, exist_ok=True)
        local.write_text(res.text, encoding="utf-8")
    return local.read_text(encoding="utf-8-sig")


async def staples(client: httpx.AsyncClient, settings: Settings) -> Staples:
    files: dict[str, str] = {}
    out = []
    for food, unit, path, commodity, attribute in PER_PERSON:
        try:
            if path not in files:
                files[path] = await _csv(client, settings, path)
        except (httpx.HTTPError, AdapterError, OSError) as err:
            raise AdapterError(f"USDA ERS food availability unreadable: {err}") from err
        hit = latest(files[path], commodity, attribute)
        out.append(PerPerson(
            food=food, amount=round(hit[1], 1) if hit else None, unit=unit,
            year=hit[0] if hit else None, source=ERS, url=f"https://www.ers.usda.gov/{path}",
        ))  # fmt: skip
    return Staples(
        per_person=out,
        yields=[
            Yield(key=k, amount=a, unit=u, basis=b, source=s, url=url)
            for k, a, u, b, s, url in YIELDS
        ],
        retrieved_at=datetime.now(UTC).isoformat(timespec="seconds"),
        note="What reaches the market per person, before waste at home. Yields are commercial "
        "or recorded-herd averages: a homestead's are usually lower.",
    )
