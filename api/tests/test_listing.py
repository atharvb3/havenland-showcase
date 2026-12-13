"""What a land listing says, against the county's records (app/models.check_listing)."""

import pytest
from fastapi.testclient import TestClient

from app.main import create_app
from app.models import Listing, check_listing

T = "2026-10-26T00:00:00+00:00"


def listing(**kw) -> Listing:
    return Listing(entered_at=T, **kw)


def test_matching_acres_say_so_and_price_per_acre_is_from_the_listing():
    # 1321 Webber Rd, Mountain Home AR: 21.7 ac listed at $549,995; the assessor has 21.69.
    c = check_listing(listing(price_usd=549_995, acres=21.7), 12.43, 21.69)
    assert c.price_per_acre == round(549_995 / 21.7)
    assert c.price_per_mapped_acre == round(549_995 / 12.43)
    assert c.vs_assessor_pct == pytest.approx(0.0, abs=0.1)
    assert c.notes == ["The listing's 21.7 acres match the assessor's 21.69."]


def test_more_acres_than_the_parcel_suggests_another_parcel():
    # 3044 Buford Cutoff: listed as 17.5 ac; the parcel at the address has 9.81.
    c = check_listing(listing(acres=17.5), 10.21, 9.81)
    assert c.vs_assessor_pct == pytest.approx(78.4, abs=0.1)
    assert "Neighbouring parcel" in c.notes[0] and "78.4% more" in c.notes[0]
    assert c.price_per_acre is None  # no price entered: unknown, not zero


def test_fewer_acres_suggest_a_split():
    # 13655 N Pheasant Run: 21.81 ac of a 38.02-acre parcel ("proposed split").
    c = check_listing(listing(acres=21.81), 38.79, 38.02)
    assert c.vs_assessor_pct < 0 and "split" in c.notes[0]


def test_without_assessor_acres_the_measured_boundary_is_used():
    c = check_listing(listing(acres=10), 12.0, None)
    assert c.vs_assessor_pct is None and c.vs_mapped_pct == pytest.approx(-16.7, abs=0.1)
    assert "measured" in c.notes[0]
    assert check_listing(listing(acres=10), None, None).notes == []


@pytest.fixture
def api(settings):
    with TestClient(create_app(settings)) as c:
        yield c


def test_a_listing_is_saved_stamped_checked_and_cleared(api):
    sid = api.post("/sites", json={"name": "Webber", "lat": 36.3747, "lon": -92.4184}).json()["id"]
    body = {"url": "https://example.org/listing/1", "price_usd": 549995, "acres": 21.7}
    site = api.patch(f"/sites/{sid}", json={"listing": body}).json()
    assert site["listing"]["acres"] == 21.7 and site["listing"]["entered_at"]
    assert site["listing_check"]["price_per_acre"] == round(549995 / 21.7)
    # No boundary yet: nothing to compare the acres with.
    assert site["listing_check"]["vs_mapped_pct"] is None and site["listing_check"]["notes"] == []
    ring = [[-92.42, 36.374], [-92.417, 36.374], [-92.417, 36.376], [-92.42, 36.376]]
    site = api.patch(f"/sites/{sid}", json={"boundary": ring}).json()
    assert site["listing"]["acres"] == 21.7  # a new boundary keeps the listing
    assert site["listing_check"]["vs_mapped_pct"] is not None
    assert api.get(f"/sites/{sid}").json()["listing"]["price_usd"] == 549995
    assert api.patch(f"/sites/{sid}", json={"listing": None}).json()["listing"] is None


@pytest.mark.parametrize(
    "bad",
    [
        {"url": "javascript:alert(1)"},
        {"acres": 0},
        {"acres": -3},
        {"price_usd": -1},
        {"note": "x" * 301},
    ],
)
def test_bad_listings_are_refused(api, bad):
    sid = api.post("/sites", json={"name": "x", "lat": 36.37, "lon": -92.42}).json()["id"]
    assert api.patch(f"/sites/{sid}", json={"listing": bad}).status_code == 422
