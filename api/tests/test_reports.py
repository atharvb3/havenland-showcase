"""Deleting messages and conversations, and reports: a copy kept as reported, block in the same
step, only admins see them, and a deleted reporter's reports stay unlinked."""

import dataclasses

import pytest
from fastapi.testclient import TestClient

from app.main import create_app

PW = "correct horse battery"


@pytest.fixture
def app(settings):
    return create_app(dataclasses.replace(settings, admins=("boss@example.com",)))


def person(app, email: str, listed=True):
    c = TestClient(app)
    c.__enter__()
    body = {"email": email, "password": PW, "name": email[:4], "role": "regular"}
    r = c.post("/auth/signup", json=body)
    assert r.status_code == 201
    c.put("/me", json={"public": {"listed": listed}})
    c.id = r.json()["id"]
    return c


def talk(a, b):
    cid = a.post(f"/messages/to/{b.id}", json={"body": "Wire the deposit to this account"}).json()[
        "id"
    ]
    b.post(f"/messages/{cid}", json={"body": "No thanks"})
    return cid


def test_delete_a_message_for_both_and_a_conversation_for_me(app):
    a, b = person(app, "aaaa@example.com"), person(app, "bbbb@example.com")
    cid = talk(a, b)
    mine = [m for m in a.get(f"/messages/{cid}").json()["messages"] if m["sender"] == a.id][0]
    theirs = [m for m in a.get(f"/messages/{cid}").json()["messages"] if m["sender"] == b.id][0]
    assert a.delete(f"/messages/{cid}/m/{theirs['id']}").status_code == 403
    assert a.delete(f"/messages/{cid}/m/{mine['id']}").status_code == 204
    assert [m["body"] for m in b.get(f"/messages/{cid}").json()["messages"]] == ["No thanks"]
    # Deleting the conversation empties my inbox; a new message brings back only what's new.
    assert a.delete(f"/messages/{cid}").status_code == 204
    assert a.get("/messages").json() == [] and len(b.get("/messages").json()) == 1
    b.post(f"/messages/{cid}", json={"body": "One more thing"})
    assert [m["body"] for m in a.get(f"/messages/{cid}").json()["messages"]] == ["One more thing"]
    # Both delete it: gone from the server.
    a.delete(f"/messages/{cid}")
    b.delete(f"/messages/{cid}")
    assert a.get(f"/messages/{cid}").status_code == 404


def test_a_request_whose_only_message_is_deleted_goes(app):
    a, b = person(app, "aaaa@example.com"), person(app, "bbbb@example.com")
    t = a.post(f"/messages/to/{b.id}", json={"body": "Oops, wrong person"}).json()
    assert a.delete(f"/messages/{t['id']}/m/{t['messages'][0]['id']}").status_code == 204
    assert b.get("/messages").json() == []


def test_a_report_keeps_a_copy_and_can_block(app):
    a, b = person(app, "aaaa@example.com"), person(app, "bbbb@example.com")
    boss = person(app, "boss@example.com", listed=False)
    cid = talk(a, b)
    scam = [m for m in b.get(f"/messages/{cid}").json()["messages"] if m["sender"] == a.id][0]
    # b can't report their own message, and a stranger can't report into the conversation.
    own = [m for m in b.get(f"/messages/{cid}").json()["messages"] if m["sender"] == b.id][0]
    bad = {"kind": "message", "target_id": own["id"], "conversation_id": cid, "reason": "scam"}
    assert b.post("/reports", json=bad).status_code == 404
    c = person(app, "cccc@example.com")
    body = {"kind": "message", "target_id": scam["id"], "conversation_id": cid,
            "reason": "scam", "note": "Asked for a wire", "block": True}  # fmt: skip
    assert c.post("/reports", json=body).status_code == 404
    assert b.post("/reports", json=body).status_code == 201
    # The sender deletes it afterwards; the report still has it.
    a.delete(f"/messages/{cid}/m/{scam['id']}")
    assert a.post(f"/messages/{cid}", json={"body": "?"}).status_code == 403  # blocked
    assert b.get("/admin/reports").status_code == 403  # not an admin
    reports = boss.get("/admin/reports").json()
    assert len(reports) == 1 and reports[0]["about"] == a.id and reports[0]["reason"] == "scam"
    assert reports[0]["copy"]["messages"][0]["body"] == "Wire the deposit to this account"
    rid = reports[0]["id"]
    done = boss.post(f"/admin/reports/{rid}/resolve", json={"resolution": "Warned"}).json()
    assert done["status"] == "resolved" and boss.get("/admin/reports").json() == []
    assert boss.get("/auth/me").json()["admin"] is True
    # The reporter deletes their account: the report stays, unlinked.
    b.delete("/me")
    left = boss.get("/admin/reports", params={"status": "resolved"}).json()
    assert len(left) == 1 and left[0]["reporter"] is None


def test_report_a_listing_or_a_profile(app):
    a, b = person(app, "aaaa@example.com"), person(app, "bbbb@example.com")
    land = {"title": "Cheap land", "kind": "land", "lat": 34.5, "lon": -112.7}
    lid = a.post("/listings", json=land).json()["id"]
    assert (
        b.post("/reports", json={"kind": "listing", "target_id": lid, "reason": "scam"}).status_code
        == 201
    )
    assert (
        b.post("/reports", json={"kind": "person", "target_id": a.id, "reason": "spam"}).status_code
        == 201
    )
    assert (
        a.post("/reports", json={"kind": "listing", "target_id": lid, "reason": "spam"}).status_code
        == 400
    )
    assert (
        b.post(
            "/reports", json={"kind": "listing", "target_id": "ex-l1", "reason": "spam"}
        ).status_code
        == 400
    )
