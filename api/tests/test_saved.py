"""Saved listings and saved searches: save and unsave, a search's count of new matches, and an
alert when a new listing matches (a fake mail server)."""

import pytest
from fastapi.testclient import TestClient

from app import notify
from app.main import create_app

PW = "correct horse battery"


@pytest.fixture
def app(settings):
    return create_app(settings)


def person(app, email):
    c = TestClient(app)
    c.__enter__()
    c.post(
        "/auth/signup", json={"email": email, "password": PW, "name": email[:4], "role": "regular"}
    )
    return c


def test_save_a_listing(app):
    buyer = person(app, "buy@example.com")
    assert buyer.put("/listings/ex-l3/save").json() == ["ex-l3"]
    saved = buyer.get("/me/saved-listings").json()
    assert [x["id"] for x in saved] == ["ex-l3"]
    assert buyer.delete("/listings/ex-l3/save").json() == []
    assert TestClient(app).get("/me/saved-listing-ids").json() == []  # signed out: none


def test_a_saved_search_counts_and_alerts_new_matches(app):
    buyer = person(app, "buy@example.com")
    seller = person(app, "sel@example.com")
    sent: list = []
    mailer = notify.Mailer("smtp.test", 587, "", "", "Havenland <a@test>", "https://h.test")
    fake = lambda m, msg: sent.append(msg) or True  # noqa: E731
    app.state.notifier = notify.Notifier(app.state.accounts, mailer, sender=fake)
    buyer.put("/me/settings", json={"email_updates": True})
    s = buyer.post("/me/searches", json={"state": "AZ", "max_price": 150000}).json()
    sid = s[0]["id"]
    assert s[0]["new"] == 0
    land = {"kind": "land", "lat": 34.5, "lon": -112.7, "state": "AZ"}
    seller.post("/listings", json={**land, "title": "Cheap acreage", "price_usd": 99000})
    seller.post("/listings", json={**land, "title": "Pricey ranch", "price_usd": 900000})
    assert buyer.get("/me/searches").json()[0]["new"] == 1
    assert len(sent) == 1 and "Cheap acreage" in sent[0]["Subject"]
    assert sent[0]["To"] == "buy@example.com"
    buyer.post(f"/me/searches/{sid}/seen")
    assert buyer.get("/me/searches").json()[0]["new"] == 0
    assert buyer.delete(f"/me/searches/{sid}").status_code == 204
    assert buyer.get("/me/searches").json() == []
