"""Messages: a first message arrives as a request, the sender waits for a reply, replying opens
it, decline and block, who can be written to, the limits, and nothing leaks between people."""

import pytest
from fastapi.testclient import TestClient

from app import messages as m
from app.main import create_app

PW = "correct horse battery"


@pytest.fixture
def app(settings):
    return create_app(settings)


def person(app, email: str, role="regular", listed=True, **public):
    c = TestClient(app)
    c.__enter__()
    r = c.post(
        "/auth/signup", json={"email": email, "password": PW, "name": email[:4], "role": role}
    )
    assert r.status_code == 201
    if role == "builder":  # Arizona has no open licence record: no network in the test
        c.put("/me", json={"builder": {"licence": "ROC1", "licence_state": "AZ"}})
    c.put("/me", json={"public": {"listed": listed, **public}})
    c.id = r.json()["id"]
    return c


def test_a_request_waits_for_a_reply_then_opens(app):
    buyer = person(app, "buyer@example.com")
    builder = person(app, "bild@example.com", role="builder")
    r = buyer.post(f"/messages/to/{builder.id}", json={"body": "Can you price a septic system?"})
    assert r.status_code == 201 and r.json()["state"] == "request_out"
    assert r.json()["can_send"] is False and "once they reply" in r.json()["why_not"]
    cid = r.json()["id"]
    # No second message before the reply, by either route.
    assert buyer.post(f"/messages/{cid}", json={"body": "Hello?"}).status_code == 403
    assert buyer.post(f"/messages/to/{builder.id}", json={"body": "Hello?"}).status_code == 403
    # The builder sees a request with one unread message.
    assert builder.get("/messages/unread").json() == {"unread": 1}
    inbox = builder.get("/messages").json()
    assert [(c["state"], c["other"]["name"], c["unread"]) for c in inbox] == [
        ("request_in", "buye", 1)
    ]
    t = builder.get(f"/messages/{cid}").json()
    assert [x["body"] for x in t["messages"]] == ["Can you price a septic system?"]
    assert builder.get("/messages/unread").json() == {"unread": 0}  # read now
    # Replying opens it for both.
    assert (
        builder.post(f"/messages/{cid}", json={"body": "Yes: send the packet."}).json()["state"]
        == "open"
    )
    t = buyer.get(f"/messages/{cid}").json()
    assert t["state"] == "open" and t["can_send"] and len(t["messages"]) == 2
    assert buyer.post(f"/messages/{cid}", json={"body": "Sent."}).status_code == 200


def test_decline_and_block(app):
    a = person(app, "aaaa@example.com")
    b = person(app, "bbbb@example.com")
    cid = a.post(f"/messages/to/{b.id}", json={"body": "Hi"}).json()["id"]
    assert a.post(f"/messages/{cid}/decline").status_code == 400  # only the recipient
    assert b.post(f"/messages/{cid}/decline").status_code == 204
    assert a.get("/messages").json() == [] and b.get("/messages").json() == []
    # A new request after a decline is allowed; after a block it isn't.
    cid = a.post(f"/messages/to/{b.id}", json={"body": "Hi again"}).json()["id"]
    assert b.post(f"/messages/{cid}/block").status_code == 204
    assert b.get("/messages").json() == []
    assert a.post(f"/messages/to/{b.id}", json={"body": "?"}).status_code == 403
    assert [x["id"] for x in b.get("/messages/blocked").json()] == [a.id]
    assert b.delete(f"/messages/blocked/{a.id}").status_code == 204


def test_who_can_be_written_to(app):
    a = person(app, "aaaa@example.com")
    hidden = person(app, "hide@example.com", listed=False)
    off = person(app, "offf@example.com", messages=False)
    assert a.post(f"/messages/to/{hidden.id}", json={"body": "Hi"}).status_code == 403
    assert a.post(f"/messages/to/{off.id}", json={"body": "Hi"}).status_code == 403
    assert a.post(f"/messages/to/{a.id}", json={"body": "Hi"}).status_code == 400
    assert a.post("/messages/to/ex-p4", json={"body": "Hi"}).status_code == 400
    # Someone not in the directory can be written to about their listing.
    lid = hidden.post(
        "/listings", json={"title": "Ten acres", "kind": "land", "lat": 34.5, "lon": -112.7}
    ).json()["id"]
    r = a.post(
        f"/messages/to/{hidden.id}", json={"body": "Is it still for sale?", "listing_id": lid}
    )
    assert r.status_code == 201 and r.json()["listing_title"] == "Ten acres"
    out = TestClient(app)
    assert out.post(f"/messages/to/{hidden.id}", json={"body": "Hi"}).status_code == 401
    assert out.get("/messages/unread").json() == {"unread": 0}


def test_strangers_cant_read_a_conversation(app):
    a = person(app, "aaaa@example.com")
    b = person(app, "bbbb@example.com")
    c = person(app, "cccc@example.com")
    cid = a.post(f"/messages/to/{b.id}", json={"body": "Private"}).json()["id"]
    assert c.get(f"/messages/{cid}").status_code == 404
    assert c.post(f"/messages/{cid}", json={"body": "x"}).status_code == 404


def test_new_conversations_a_day_are_limited(app, monkeypatch):
    monkeypatch.setattr(m, "NEW_PER_DAY", 2)
    a = person(app, "aaaa@example.com")
    others = [person(app, f"o{i}xx@example.com") for i in range(3)]
    codes = [a.post(f"/messages/to/{o.id}", json={"body": "Hi"}).status_code for o in others]
    assert codes == [201, 201, 429]


def test_a_deleted_account_takes_its_conversations(app):
    a = person(app, "aaaa@example.com")
    b = person(app, "bbbb@example.com")
    a.post(f"/messages/to/{b.id}", json={"body": "Hi"})
    assert a.delete("/me").status_code == 204
    assert b.get("/messages").json() == [] and b.get("/messages/unread").json() == {"unread": 0}


def test_scam_warning_signs_are_shown_to_the_reader_not_the_sender(app):
    a = person(app, "aaaa@example.com")
    b = person(app, "bbbb@example.com")
    body = {"body": "I'm overseas and can't show it. Wire the $2,000 deposit today to hold it."}
    cid = a.post(f"/messages/to/{b.id}", json=body).json()["id"]
    mine = a.get(f"/messages/{cid}").json()
    assert mine["messages"][0]["flags"] == [] and mine["scam_advice"] is None
    theirs = b.get(f"/messages/{cid}").json()
    seen = {f["id"] for f in theirs["messages"][0]["flags"]}
    assert {"wire", "deposit", "away"} <= seen
    assert "title or escrow company" in theirs["scam_advice"]
    ok = b.post(f"/messages/{cid}", json={"body": "We'll wire the shop for 240V."}).json()
    assert a.get(f"/messages/{cid}").json()["messages"][-1]["flags"] == []
    assert ok["state"] == "open"
