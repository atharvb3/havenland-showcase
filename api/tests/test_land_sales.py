"""Public land for sale: Arkansas's state-land list and BLM's competitive sale notices from
recorded answers; owner names never kept; prices and acres only as published."""

import json
from datetime import date

import pytest
import respx

from app import land_sales
from tests.conftest import fixture_json

LINCOLN = "Notice of Realty Action: Competitive Sale of Public Land in Lincoln County, NV"


async def test_arkansas_list_as_published_without_owners(client, settings):
    with respx.mock as router:
        route = router.post(land_sales.COSL_GRID).respond(
            json={
                "Data": [
                    {**r, "Owner": "SOMEONE"} for r in fixture_json("cosl_baxter.json")["Data"]
                ]
            }
        )
        r = await land_sales.cosl_sales(client, settings.data_dir, "Baxter")
        again = await land_sales.cosl_sales(client, settings.data_dir, "Baxter")
    assert route.call_count == 1  # read once a day
    assert "CoSLCountyName~eq~%27BAXTER%27" in route.calls[0].request.content.decode()
    first = r.items[0]
    assert (first.state, first.county, first.parcel_number) == ("AR", "Baxter", "010-02590-456")
    assert first.acres is None  # 0 in the list means unknown
    assert first.price == 106.5 and first.plss == "T18N R12W S4"
    assert "title" in (first.note or "")
    assert len(again.items) == len(r.items)
    kept = (settings.data_dir / "land_sales" / "cosl_BAXTER.json").read_text(encoding="utf-8")
    assert "SOMEONE" not in kept and "Owner" not in kept


@pytest.mark.parametrize(
    "title, keep",
    [
        ("Notice of Realty Action: Competitive Sale of Public Land in Clark County, NV", True),
        ("Notice of Realty Action: Modified Competitive Sealed-Bid Sale, Washoe County", True),
        ("Notice of Realty Action: Non-Competitive Direct Sale, Cameron Parish, LA", False),
        ("Notice of Realty Action: Direct Sale of Public Land in Emery County, Utah", False),
        ("Notice of Realty Action: Recreation and Public Purposes Act Classification", False),
        (
            "Notice of Realty Action: Non Competitive Conveyance of Public Land, Mohave County",
            False,
        ),
        ("Notice of Intent To Amend the Resource Management Plan; Notice of Realty Action", False),
    ],
)
def test_only_sales_open_to_bidders(title, keep):
    assert land_sales.competitive(title) is keep


async def test_blm_notices_from_the_federal_register(client, settings):
    recorded = fixture_json("fedreg_blm_sales.json")
    recorded["results"].append(
        {
            "title": LINCOLN,
            "publication_date": "2026-09-01",
            "html_url": "https://www.federalregister.gov/d/2026-00001",
        }
    )
    with respx.mock as router:
        router.get(land_sales.FEDREG).respond(json=recorded)
        r = await land_sales.blm_sales(client, settings.data_dir, today=date(2026, 10, 31))
    titles = [i.title for i in r.items]
    # The 2024 Clark County sale is long past; February 2026's is within the window.
    assert not any("11 Parcels" in (t or "") for t in titles)
    assert any("22 Parcels" in (t or "") for t in titles)
    assert LINCOLN in titles
    assert not any("Direct Sale" in (t or "") for t in titles)
    assert all(i.url.startswith("https://www.federalregister.gov/") for i in r.items)


def test_directory_links_are_official():
    assert all(p.url.startswith("https://") for p in land_sales.DIRECTORY)
    assert json.dumps([p.model_dump() for p in land_sales.DIRECTORY])


def test_a_sale_date_in_the_summary_decides():
    text = "Sealed bids must be received by December 4, 2026; the oral auction is December 9, 2026."
    assert land_sales.sale_date(text) == date(2026, 12, 9)
    assert land_sales.sale_date("no dates here") is None
