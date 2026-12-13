"""Fixes from the marketplace review (2026-11-07): a licence check isn't reused across kinds,
answers alert only the bids they changed, deleted accounts take their listing photos, uploads
are capped before they're read, sign-in waits are per address, message limits count sends,
answers land once, the owner keeps a board whose builder left, due dates and price dates hold,
a block isn't announced, brokerages only for agents, Message buttons that work, and names that
aren't blank."""

import io
from datetime import date, timedelta

import pytest
import respx
from fastapi import HTTPException
from fastapi.testclient import TestClient
from PIL import Image

from app import accounts, licences, notify
from app.main import create_app

PW = "correct horse battery"
SPOT = {"lat": 34.5, "lon": -112.7, "state": "AZ"}
PROJECT = {"title": "Cabin on ten acres", **SPOT}
BID = {"amount_usd": 150000, "weeks": 20}
MAILER = notify.Mailer(host="smtp.test", port=587, user="u", password="p",
                       sender="Havenland <alerts@test>", base_url="https://haven.test")  # fmt: skip


@pytest.fixture
def app(settings):
    return create_app(settings)


def person(app, email, role="regular", **profile):
    c = TestClient(app)
    c.__enter__()
    r = c.post("/auth/signup", json={"email": email, "password": PW, "name": email.split("@")[0],
                                     "role": role})  # fmt: skip
    c.id = r.json()["id"]
    if role == "builder":
        c.put("/me", json={"builder": {"licence": "ROC1", "licence_state": "AZ"}})
    if role == "supplier":
        c.put("/me", json={"supplier": {"business": f"{email[:4]} Yard"}})
    if profile:
        c.put("/me", json=profile)
    return c


def jpeg() -> bytes:
    buf = io.BytesIO()
    Image.new("RGB", (64, 48), (90, 120, 80)).save(buf, format="JPEG")
    return buf.getvalue()


def test_a_licence_check_isnt_reused_for_another_title(app):
    arch = person(app, "arch@example.com", "designer")
    co = next(s for s in licences.SOURCES if s.state == "CO" and "architect" in s.kinds)
    row = {"licensetype": "ARC", "licensenumber": "401416", "licensestatusdescription": "Active",
           "licenseexpirationdate": "2030-10-31T00:00:00.000"}  # fmt: skip
    with respx.mock as router:
        router.get(co.url).respond(json=[row])
        r = arch.put("/me", json={"designer": {"discipline": "architect", "licence": "401416",
                                                "licence_state": "CO"}})  # fmt: skip
    assert r.json()["designer"]["licence_check"]["status"] == "verified"
    with respx.mock as router:
        route = router.get(co.url).respond(json=[])  # no engineer with that number
        r = arch.put("/me", json={"designer": {"discipline": "engineer", "licence": "401416",
                                                "licence_state": "CO"}})  # fmt: skip
    chk = r.json()["designer"]["licence_check"]
    assert route.called and chk["kind"] == "engineer" and chk["status"] == "not_found"


def test_an_answer_alerts_only_the_bids_it_changed(app):
    sent: list = []
    owner = person(app, "own@example.com")
    b1 = person(app, "bld1@example.com", "builder")
    b2 = person(app, "bld2@example.com", "builder")
    yard = person(app, "yard@example.com", "supplier")
    for c in (b1, b2, yard):
        c.put("/me/settings", json={"email_updates": True})
    pid = owner.post("/projects", json={**PROJECT, "wants": ["build", "supply"]}).json()["id"]
    b1.post(f"/projects/{pid}/bid", json=BID)
    b2.post(f"/projects/{pid}/bid", json=BID)
    yard.post(f"/projects/{pid}/bid", json={"amount_usd": 900})
    bids = {b["builder"]["id"]: b["id"] for b in owner.get(f"/projects/{pid}").json()["bids"]}
    app.state.notifier = notify.Notifier(
        app.state.accounts, MAILER, sender=lambda m, msg: sent.append(msg) or True
    )
    owner.post(f"/projects/{pid}/bids/{bids[b1.id]}/accept")
    assert sorted(m["To"] for m in sent) == ["bld1@example.com", "bld2@example.com"]
    sent.clear()
    owner.post(f"/projects/{pid}/bids/{bids[yard.id]}/decline")  # later: only the supplier
    assert [m["To"] for m in sent] == ["yard@example.com"]
    assert "materials quote" in sent[0]["Subject"]


def test_deleting_an_account_removes_its_listing_photos(app):
    lister = person(app, "lis@example.com")
    lid = lister.post("/listings", json={"title": "Ten acres", "kind": "land", **SPOT}).json()["id"]
    r = lister.post(f"/listings/{lid}/photos", content=jpeg(),
                    headers={"content-type": "image/jpeg"})  # fmt: skip
    photo = r.json()["photos"][0]
    assert lister.get(f"/listing-photos/{photo}.jpg").status_code == 200
    assert lister.delete("/me").status_code == 204
    assert TestClient(app).get(f"/listing-photos/{photo}.jpg").status_code == 404


def test_uploads_are_refused_before_their_body_is_read(app):
    lister = person(app, "lis@example.com")
    lid = lister.post("/listings", json={"title": "Ten acres", "kind": "land", **SPOT}).json()["id"]
    stranger = TestClient(app)
    r = stranger.post(f"/listings/{lid}/photos", content=jpeg(),
                      headers={"content-type": "image/jpeg"})  # fmt: skip
    assert r.status_code == 401
    other = person(app, "oth@example.com")
    r = other.post(f"/listings/{lid}/photos", content=jpeg(),
                   headers={"content-type": "image/jpeg"})  # fmt: skip
    assert r.status_code == 403
    big = {"content-type": "image/jpeg", "content-length": "999999999"}
    r = lister.post(f"/listings/{lid}/photos", content=b"x", headers=big)
    assert r.status_code == 413
    # A picture with too many pixels for its bytes (a "decompression bomb") is refused.
    buf = io.BytesIO()
    Image.new("1", (9000, 9000)).save(buf, format="PNG")
    r = lister.post(f"/listings/{lid}/photos", content=buf.getvalue(),
                    headers={"content-type": "image/png"})  # fmt: skip
    assert r.status_code == 422


def test_wrong_guesses_from_elsewhere_dont_lock_the_owner_out(app):
    with TestClient(app):
        acc = app.state.accounts
        person(app, "maya@example.com")
        for _ in range(accounts.FAILS_ALLOWED):
            with pytest.raises(HTTPException):
                acc.check("maya@example.com", "wrong guess!", "203.0.113.9")
        with pytest.raises(HTTPException) as err:
            acc.check("maya@example.com", PW, "203.0.113.9")
        assert err.value.status_code == 429
        assert acc.check("maya@example.com", PW, "198.51.100.4").email == "maya@example.com"


def test_message_limits_count_what_was_sent(app, monkeypatch):
    from app import messages

    monkeypatch.setattr(messages, "NEW_PER_DAY", 2)
    a = person(app, "aaaa@example.com")
    people = [person(app, f"p{i}xx@example.com", public={"listed": True}) for i in range(3)]
    for p in people[:2]:
        assert a.post(f"/messages/to/{p.id}", json={"body": "Hello there"}).status_code == 201
        cid = p.get("/messages").json()[0]["id"]
        p.post(f"/messages/{cid}/decline")  # the request is removed
    r = a.post(f"/messages/to/{people[2].id}", json={"body": "Hello there"})
    assert r.status_code == 429  # declined requests still count


def test_answers_land_once(app):
    owner = person(app, "own@example.com")
    b1 = person(app, "bld1@example.com", "builder")
    pid = owner.post("/projects", json=PROJECT).json()["id"]
    b1.post(f"/projects/{pid}/bid", json=BID)
    bid = owner.get(f"/projects/{pid}").json()["bids"][0]["id"]
    assert owner.post(f"/projects/{pid}/bids/{bid}/accept").status_code == 200
    assert owner.post(f"/projects/{pid}/bids/{bid}/accept").status_code == 404
    assert b1.post(f"/projects/{pid}/bid/withdraw").status_code == 404
    proposed = b1.post(f"/projects/{pid}/board/changes",
                       json={"title": "Metal roof", "cost_usd": 900}).json()  # fmt: skip
    cid = proposed["changes"][0]["id"]
    assert owner.put(f"/projects/{pid}/board/changes/{cid}",
                     json={"status": "accepted"}).status_code == 200  # fmt: skip
    assert owner.put(f"/projects/{pid}/board/changes/{cid}",
                     json={"status": "declined"}).status_code == 409  # fmt: skip


def test_the_owner_keeps_the_board_when_the_builder_leaves(app):
    owner = person(app, "own@example.com")
    b1 = person(app, "bld1@example.com", "builder")
    pid = owner.post("/projects", json=PROJECT).json()["id"]
    b1.post(f"/projects/{pid}/bid", json=BID)
    bid = owner.get(f"/projects/{pid}").json()["bids"][0]["id"]
    owner.post(f"/projects/{pid}/bids/{bid}/accept")
    owner.post(f"/projects/{pid}/board/updates", json={"body": "Pad poured"})
    assert b1.delete("/me").status_code == 204
    board = owner.get(f"/projects/{pid}/board")
    assert board.status_code == 200 and board.json()["role"] == "owner"
    assert [u["body"] for u in board.json()["updates"]] == ["Pad poured"]


def test_due_dates_and_price_dates_hold(app):
    owner = person(app, "own@example.com")
    b1 = person(app, "bld1@example.com", "builder")
    yard = person(app, "yard@example.com", "supplier")
    past = (date.today() - timedelta(days=3)).isoformat()
    soon = (date.today() + timedelta(days=30)).isoformat()
    late = owner.post("/projects", json={**PROJECT, "bids_due": past}).json()
    assert late["past_due"]
    r = b1.post(f"/projects/{late['id']}/bid", json=BID)
    assert r.status_code == 409 and past in r.json()["detail"]
    pid = owner.post("/projects", json={**PROJECT, "wants": ["supply"], "bids_due": soon}).json()
    pid = pid["id"]
    yard.post(f"/projects/{pid}/bid", json={"amount_usd": 900, "valid_until": past})
    quote = owner.get(f"/projects/{pid}").json()["bids"][0]["id"]
    r = owner.post(f"/projects/{pid}/bids/{quote}/accept")
    assert r.status_code == 409 and "good until" in r.json()["detail"]
    yard.post(f"/projects/{pid}/bid", json={"amount_usd": 900, "valid_until": soon})
    assert owner.post(f"/projects/{pid}/bids/{quote}/accept").status_code == 200


def test_a_block_isnt_announced_to_the_blocked(app):
    a = person(app, "aaaa@example.com")
    b = person(app, "bbbb@example.com", public={"listed": True})
    a.post(f"/messages/to/{b.id}", json={"body": "Hello there"})
    cid = b.get("/messages").json()[0]["id"]
    assert b.post(f"/messages/{cid}/block").status_code == 204
    seen = a.get(f"/messages/{cid}").json()["why_not"]
    assert seen == "This conversation is closed." and "block" not in seen.lower()
    assert "unblock" in b.get(f"/messages/{cid}").json()["why_not"]


def test_listing_and_project_say_who_can_be_reached(app):
    lic = {"licence": "SA1", "licence_state": "AZ", "brokerage": "Big Realty"}
    agent = person(app, "agen@example.com", "agent", agent=lic)
    lid = agent.post("/listings", json={"title": "Ten acres", "kind": "land", **SPOT}).json()["id"]
    assert agent.get(f"/listings/{lid}").json()["lister"]["brokerage"] == "Big Realty"
    agent.put("/me", json={"role": "regular", "public": {"listed": False, "messages": False}})
    lister = TestClient(app).get(f"/listings/{lid}").json()["lister"]
    assert lister["brokerage"] is None and not lister["listed"] and not lister["messages"]
    # A project's owner, unlisted with no listing: a stranger can't write, a bidder can.
    owner = person(app, "own@example.com")
    pid = owner.post("/projects", json=PROJECT).json()["id"]
    stranger = person(app, "stra@example.com")
    assert stranger.get(f"/projects/{pid}").json()["owner_reachable"] is False
    b1 = person(app, "bld1@example.com", "builder")
    b1.post(f"/projects/{pid}/bid", json=BID)
    assert b1.get(f"/projects/{pid}").json()["owner_reachable"] is True
    assert owner.get(f"/projects/{pid}").json()["owner_reachable"] is None
    assert owner.get(f"/projects/{pid}").json()["bids"][0]["builder"]["listed"] is False


def test_names_cant_be_blank(app):
    c = TestClient(app)
    r = c.post("/auth/signup", json={"email": "x@example.com", "password": PW, "name": "   "})
    assert r.status_code == 422
    p = person(app, "maya@example.com")
    assert p.put("/me", json={"name": "   "}).status_code == 422
    assert p.put("/me", json={"name": "  Maya  "}).json()["name"] == "Maya"
