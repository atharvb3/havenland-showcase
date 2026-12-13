"""Staple foods: ERS per-person availability from its CSVs (recorded rows, trimmed), the latest
year with a value, "NA" kept as missing, and the published yields with their sources."""

import respx

from app import staples

GRAINS = (
    "Commodity,Year,Attribute,Value,Notes\n"
    "Wheat flour: Supply and use,2021,Food availability-Per capita availability-Pounds,131.5,\n"
    "Wheat flour: Supply and use,2022,Food availability-Per capita availability-Pounds,132.90767,\n"
    "Wheat flour: Supply and use,2023,Food availability-Per capita availability-Pounds,NA,\n"
)
EGGS = (
    "Commodity,Year,Attribute,Value,Notes\n"
    "Eggs: Per capita availability,2021,Total-Farm weight-Number-Per capita-Number,279.622235,\n"
)


@respx.mock
async def test_per_person_and_yields(client, settings):
    respx.get("https://www.ers.usda.gov/media/5353/grains.csv").respond(text=GRAINS)
    respx.get("https://www.ers.usda.gov/media/5333/eggs.csv").respond(text=EGGS)
    respx.get(url__regex=r"https://www\.ers\.usda\.gov/media/.*").respond(
        text="Commodity,Year,Attribute,Value\n"
    )
    r = await staples.staples(client, settings)
    by = {p.food: p for p in r.per_person}
    assert (by["Wheat flour"].amount, by["Wheat flour"].year) == (132.9, 2022)  # NA skipped
    assert (by["Eggs"].amount, by["Eggs"].unit) == (279.6, "eggs")
    assert by["Beef"].amount is None and by["Beef"].year is None  # no value: unknown
    assert all(p.source.startswith("USDA ERS") for p in r.per_person)
    y = {x.key: x for x in r.yields}
    assert y["eggs_per_hen"].amount == 288 and "NASS" in y["eggs_per_hen"].source
    assert y["wheat_bu_per_100lb_flour"].amount == 2.252 and "AH-697" in y["wheat_lb_per_bu"].source
    chicken = y["chicken_per_bird"]
    assert chicken.amount == 5.01 and "Poultry Slaughter" in chicken.source
    assert "homestead" in r.note
    # Read once into data/: a second call asks nothing.
    n = len(respx.calls)
    await staples.staples(client, settings)
    assert len(respx.calls) == n
