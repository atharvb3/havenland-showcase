"""Projects and bids: who can post, who can bid (licensed builders), who sees which bids,
accepting one declines the rest, withdrawing and revising, and messaging between the two."""

import pytest
from fastapi.testclient import TestClient

from app.main import create_app

PW = "correct horse battery"
PROJECT = {"title": "Cabin and septic on 10 acres", "description": "A 2-bed cabin on a pad.",
           "lat": 34.5, "lon": -112.7, "state": "AZ", "budget_low": 150000,
           "budget_high": 220000}  # fmt: skip
BID = {"amount_usd": 185000, "weeks": 20, "includes": "Pad, cabin shell, septic"}


@pytest.fixture
def app(settings):
    return create_app(settings)


def person(app, email: str, role="regular", licensed=True):
    c = TestClient(app)
    c.__enter__()
    r = c.post(
        "/auth/signup", json={"email": email, "password": PW, "name": email[:4], "role": role}
    )
    c.id = r.json()["id"]
    if role == "builder" and licensed:  # Arizona: no open record, so no network in the test
        c.put("/me", json={"builder": {"licence": "ROC1", "licence_state": "AZ"}})
    return c


def test_post_bid_and_accept(app):
    owner = person(app, "own@example.com")
    b1 = person(app, "bld1@example.com", "builder")
    b2 = person(app, "bld2@example.com", "builder")
    pid = owner.post("/projects", json=PROJECT).json()["id"]
    assert b1.post(f"/projects/{pid}/bid", json=BID).status_code == 200
    assert b2.post(f"/projects/{pid}/bid", json={**BID, "amount_usd": 172000}).status_code == 200
    # The owner sees both bids, with the licence; each builder sees only their own; a stranger
    # sees the count.
    mine = owner.get(f"/projects/{pid}").json()
    assert mine["mine"] and len(mine["bids"]) == 2 and mine["bid_count"] == 2
    assert mine["bids"][0]["licence"] == "ROC1" and mine["bids"][0]["licence_state"] == "AZ"
    assert [b["amount_usd"] for b in b1.get(f"/projects/{pid}").json()["bids"]] == [185000]
    stranger = TestClient(app).get(f"/projects/{pid}").json()
    assert stranger["bids"] == [] and stranger["bid_count"] == 2
    # A builder revises a pending bid.
    assert b1.post(f"/projects/{pid}/bid", json={**BID, "amount_usd": 179000}).status_code == 200
    # Accept b2's: awarded, b1's declined, no more bids.
    bid2 = next(b for b in mine["bids"] if b["builder"]["id"] == b2.id)["id"]
    after = owner.post(f"/projects/{pid}/bids/{bid2}/accept").json()
    assert after["status"] == "awarded"
    assert {b["builder"]["id"]: b["status"] for b in after["bids"]} == {
        b1.id: "declined", b2.id: "accepted"}  # fmt: skip
    assert b1.post(f"/projects/{pid}/bid", json=BID).status_code == 409
    # The owner and the builder can message each other though neither is in the directory.
    r = owner.post(f"/messages/to/{b2.id}", json={"body": "Let's sign the contract."})
    assert r.status_code == 201
    assert TestClient(app).get("/projects").json() == []  # awarded: off the open list


def test_who_can_bid(app):
    owner = person(app, "own@example.com")
    pid = owner.post("/projects", json=PROJECT).json()["id"]
    assert owner.post(f"/projects/{pid}/bid", json=BID).status_code == 400  # own project
    regular = person(app, "reg@example.com")
    assert regular.post(f"/projects/{pid}/bid", json=BID).status_code == 403
    unlicensed = person(app, "unl@example.com", "builder", licensed=False)
    r = unlicensed.post(f"/projects/{pid}/bid", json=BID)
    assert r.status_code == 403 and "to bid" in r.json()["detail"]
    assert TestClient(app).post(f"/projects/{pid}/bid", json=BID).status_code == 401
    # Only the owner changes or closes the project.
    builder = person(app, "bld@example.com", "builder")
    assert builder.put(f"/projects/{pid}", json=PROJECT).status_code == 403
    assert builder.post(f"/projects/{pid}/close").status_code == 403


def test_withdraw_decline_close_and_scam_signs(app):
    owner = person(app, "own@example.com")
    b = person(app, "bld@example.com", "builder")
    pid = owner.post("/projects", json=PROJECT).json()["id"]
    wire = {**BID, "note": "Wire the deposit today to hold the start date."}
    b.post(f"/projects/{pid}/bid", json=wire)
    seen = owner.get(f"/projects/{pid}").json()["bids"][0]
    assert {f["id"] for f in seen["scam_flags"]} >= {"wire", "deposit"}
    assert b.post(f"/projects/{pid}/bid/withdraw").json()["bid_count"] == 0
    b.post(f"/projects/{pid}/bid", json=BID)  # back in
    bid = owner.get(f"/projects/{pid}").json()["bids"][0]["id"]
    assert (
        owner.post(f"/projects/{pid}/bids/{bid}/decline").json()["bids"][0]["status"] == "declined"
    )
    closed = owner.post(f"/projects/{pid}/close").json()
    assert closed["status"] == "closed"
    assert [p["id"] for p in owner.get("/projects", params={"mine": True}).json()] == [pid]
    assert [p["id"] for p in b.get("/projects", params={"bidding": True}).json()] == [pid]
    bad = owner.post("/projects", json={**PROJECT, "budget_low": 9, "budget_high": 1})
    assert bad.status_code == 422


def test_design_bids_and_supply_quotes(app):
    owner = person(app, "own@example.com")
    pid = owner.post("/projects", json={**PROJECT, "wants": ["supply", "design", "build"]}).json()[
        "id"
    ]
    plain = owner.post("/projects", json=PROJECT).json()
    assert plain["wants"] == ["build"] and plain["taking"] == ["build"]
    arch = person(app, "arch@example.com", "designer")
    # An architect needs a licence to bid, as to be listed; a building designer doesn't.
    arch.put("/me", json={"designer": {"discipline": "architect", "firm": "A+B"}})
    r = arch.post(f"/projects/{pid}/bid", json={"amount_usd": 18000, "weeks": 8})
    assert r.status_code == 403 and "to bid" in r.json()["detail"]
    arch.put("/me", json={"designer": {"discipline": "architect", "firm": "A+B Studio",
                                       "licence": "ARC-1", "licence_state": "AZ"}})  # fmt: skip
    assert arch.post(f"/projects/{pid}/bid", json={"amount_usd": 18000}).status_code == 200
    drafter = person(app, "draf@example.com", "designer")
    drafter.put("/me", json={"designer": {"discipline": "designer"}})
    assert drafter.post(f"/projects/{pid}/bid", json={"amount_usd": 9000}).status_code == 200
    # A supplier needs the business's name; any number of quotes can be accepted.
    yard = person(app, "yard@example.com", "supplier")
    r = yard.post(f"/projects/{pid}/bid", json={"amount_usd": 42000})
    assert r.status_code == 403
    yard.put("/me", json={"supplier": {"business": "Pine Yard", "supplies": ["Lumber"]}})
    quote = {"amount_usd": 42000, "weeks": 3, "includes": "Framing package",
             "valid_until": "2026-12-31"}  # fmt: skip
    assert yard.post(f"/projects/{pid}/bid", json=quote).status_code == 200
    solar = person(app, "sola@example.com", "supplier")
    solar.put("/me", json={"supplier": {"business": "Sun Supply"}})
    assert solar.post(f"/projects/{pid}/bid", json={"amount_usd": 15000}).status_code == 200
    # Only on projects that ask for them; agents never bid.
    assert yard.post(f"/projects/{plain['id']}/bid", json=quote).status_code == 409
    agent = person(app, "agen@example.com", "agent")
    assert agent.post(f"/projects/{pid}/bid", json=BID).status_code == 403
    b = person(app, "bld@example.com", "builder")
    assert b.post(f"/projects/{pid}/bid", json=BID).status_code == 200

    p = owner.get(f"/projects/{pid}").json()
    assert p["wants"] == ["build", "design", "supply"]
    assert p["counts"] == {"build": 1, "design": 2, "supply": 2}
    by = {x["builder"]["id"]: x for x in p["bids"]}
    assert by[arch.id]["kind"] == "design" and by[arch.id]["discipline"] == "architect"
    assert by[arch.id]["firm"] == "A+B Studio" and by[arch.id]["licence"] == "ARC-1"
    assert by[yard.id]["kind"] == "supply" and by[yard.id]["firm"] == "Pine Yard"
    assert by[yard.id]["valid_until"] == "2026-12-31" and by[yard.id]["licence"] is None
    assert by[b.id]["kind"] == "build" and by[b.id]["licence"] == "ROC1"
    # The listing filter by kind.
    assert pid in [x["id"] for x in yard.get("/projects", params={"taking": "supply"}).json()]
    assert plain["id"] not in [
        x["id"] for x in yard.get("/projects", params={"taking": "supply"}).json()
    ]

    # Accept the architect: the drafter's design bid is declined; build and supply untouched.
    p = owner.post(f"/projects/{pid}/bids/{by[arch.id]['id']}/accept").json()
    st = {x["builder"]["id"]: x["status"] for x in p["bids"]}
    assert st == {arch.id: "accepted", drafter.id: "declined", yard.id: "pending",
                  solar.id: "pending", b.id: "pending"}  # fmt: skip
    assert p["status"] == "open" and p["taking"] == ["build", "supply"]
    assert drafter.post(f"/projects/{pid}/bid", json={"amount_usd": 8000}).status_code == 409
    # The build board doesn't open for a designer.
    assert owner.get(f"/projects/{pid}/board").status_code == 404
    # Both quotes accepted; then the build: the project is awarded and still takes quotes.
    owner.post(f"/projects/{pid}/bids/{by[yard.id]['id']}/accept")
    p = owner.post(f"/projects/{pid}/bids/{by[solar.id]['id']}/accept").json()
    assert sorted(x["status"] for x in p["bids"] if x["kind"] == "supply") == ["accepted"] * 2
    p = owner.post(f"/projects/{pid}/bids/{by[b.id]['id']}/accept").json()
    assert p["status"] == "awarded" and p["taking"] == ["supply"]
    board = b.get(f"/projects/{pid}/board").json()
    assert board["contract"]["bid_usd"] == BID["amount_usd"]  # the build bid, not a quote
    late = person(app, "late@example.com", "supplier")
    late.put("/me", json={"supplier": {"business": "Late Yard"}})
    assert late.post(f"/projects/{pid}/bid", json={"amount_usd": 900}).status_code == 200
    # Everyone who bid can message the owner.
    r = solar.post(f"/messages/to/{owner.id}", json={"body": "Panels ship Monday."})
    assert r.status_code == 201
    # The owner stops taking quotes: the pending one is declined, the accepted ones stand.
    p = owner.put(f"/projects/{pid}", json={**PROJECT, "wants": ["build", "design"]}).json()
    assert p["taking"] == [] and p["status"] == "awarded"
    st = {x["builder"]["id"]: x["status"] for x in p["bids"]}
    assert st[late.id] == "declined" and st[yard.id] == st[solar.id] == "accepted"
    assert owner.put(f"/projects/{pid}", json={**PROJECT, "wants": []}).status_code == 422
