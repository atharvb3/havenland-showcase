"""MU Extension's planting guide (G6201 Table 1), from the recorded table."""

import httpx
import respx

from app import garden_guide as gg
from tests.conftest import FIXTURES

PAGE = (FIXTURES / "mu_g6201_table.html").read_bytes()


def by_name(crops):
    return {c.crop: c for c in crops}


def test_every_crop_with_its_season_amounts_and_spacing():
    crops = gg.parse(PAGE.decode("utf-8", errors="replace"))
    c = by_name(crops)
    assert len(crops) == 45
    assert sum(x.season == "cool" for x in crops) == 24
    assert sum(x.season == "warm" for x in crops) == 19
    beet = c["Beet"]
    assert (beet.fresh.lo, beet.fresh.hi, beet.fresh.unit) == (5, 10, "feet")
    assert (beet.processing.lo, beet.processing.hi) == (10, 20)
    assert (beet.row_in, beet.plant_in, beet.days_lo, beet.days_hi) == (18, 3, 55, 65)
    # Counts keep their unit; a blank processing amount stays unknown.
    assert (c["Tomato, staked"].fresh.unit, c["Tomato, staked"].plant_in) == ("plants", 18)
    assert c["Cucumber"].fresh.unit == "hills" and c["Sweet potato"].fresh.unit == "slips"
    assert c["Pepper"].processing is None and c["Endive"].processing is None
    # A merged seed cell ("sets or plants") keeps the columns after it in place.
    onion = c["Onion, dry"]
    assert (onion.fresh.hi, onion.row_in, onion.plant_in, onion.days_hi) == (50, 18, 3, 120)
    # Single values and perennials' years.
    assert (c["Parsnip"].days_lo, c["Parsnip"].days_hi) == (150, 150)
    asparagus = c["Asparagus"]
    assert asparagus.season == "perennial" and asparagus.years == 3 and asparagus.days_lo is None
    assert asparagus.fresh.unit == "crowns"


def test_no_table_no_crops():
    assert gg.parse("<html><p>moved</p></html>") == []


@respx.mock
async def test_read_once_then_kept(client, settings):
    route = respx.get(gg.URL).respond(content=PAGE)
    g = await gg.garden_guide(client, settings)
    assert g.status == "ok" and len(g.crops) == 45 and g.retrieved_at
    assert "G6201" in g.source
    await gg.garden_guide(client, settings)
    assert route.call_count == 1


@respx.mock
async def test_unknown_when_unreachable_and_never_read(client, settings):
    respx.get(gg.URL).mock(side_effect=httpx.ConnectError("down"))
    g = await gg.garden_guide(client, settings)
    assert g.status == "unknown" and g.crops == [] and "down" in g.note
