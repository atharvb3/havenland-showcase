"""The build board: it opens when a bid is accepted, only the owner and that builder see and
change it (until the owner makes it public), photos lose their EXIF and stay private, payment
warning signs are flagged for the reader, and a public board becomes the listing's build record."""

import io
from datetime import date, timedelta

import pytest
from fastapi.testclient import TestClient
from PIL import Image

from app.builds import DEFAULT_STAGES
from app.main import create_app

PW = "correct horse battery"
PROJECT = {
    "title": "Cabin on 10 acres",
    "description": "A 2-bed cabin.",
    "lat": 34.5,
    "lon": -112.7,
    "state": "AZ",
    "site_id": "site-1",
}
BID = {"amount_usd": 185000, "weeks": 20}


@pytest.fixture
def app(settings):
    return create_app(settings)


def person(app, email: str, role="regular"):
    c = TestClient(app)
    c.__enter__()
    r = c.post(
        "/auth/signup", json={"email": email, "password": PW, "name": email[:4], "role": role}
    )
    c.id = r.json()["id"]
    if role == "builder":
        c.put("/me", json={"builder": {"licence": "ROC1", "licence_state": "AZ"}})
    return c


def awarded(app):
    owner = person(app, "own@example.com")
    builder = person(app, "bld@example.com", "builder")
    loser = person(app, "lose@example.com", "builder")
    pid = owner.post("/projects", json=PROJECT).json()["id"]
    builder.post(f"/projects/{pid}/bid", json=BID)
    loser.post(f"/projects/{pid}/bid", json=BID)
    bids = owner.get(f"/projects/{pid}").json()["bids"]
    won = next(b["id"] for b in bids if b["builder"]["id"] == builder.id)
    owner.post(f"/projects/{pid}/bids/{won}/accept")
    return owner, builder, loser, pid


def jpeg_with_gps() -> bytes:
    im = Image.new("RGB", (800, 600), (120, 160, 90))
    exif = Image.Exif()
    exif[0x8825] = {1: "N", 2: (34.0, 30.0, 0.0), 3: "W", 4: (112.0, 41.0, 0.0)}  # GPS IFD
    buf = io.BytesIO()
    im.save(buf, format="JPEG", exif=exif.tobytes())
    return buf.getvalue()


def test_closed_until_a_bid_is_accepted(app):
    owner = person(app, "own@example.com")
    pid = owner.post("/projects", json=PROJECT).json()["id"]
    r = owner.get(f"/projects/{pid}/board")
    assert r.status_code == 404 and "accepts a bid" in r.json()["detail"]


def test_the_crew_shares_the_board(app):
    owner, builder, loser, pid = awarded(app)
    b = owner.get(f"/projects/{pid}/board").json()
    assert b["role"] == "owner" and [s["title"] for s in b["stages"]] == DEFAULT_STAGES
    assert b["builder"]["id"] == builder.id and not b["public"]
    assert builder.get(f"/projects/{pid}/board").json()["role"] == "builder"
    # The losing bidder and a stranger see nothing.
    assert loser.get(f"/projects/{pid}/board").status_code == 404
    assert TestClient(app).get(f"/projects/{pid}/board").status_code == 404

    # The builder marks the foundation done (today by default), and posts an update on it.
    found = next(s for s in b["stages"] if s["title"] == "Foundation")
    b = builder.put(f"/projects/{pid}/board/stages/{found['id']}", json={"status": "done"}).json()
    done = next(s for s in b["stages"] if s["id"] == found["id"])
    assert done["status"] == "done" and done["done_on"] == date.today().isoformat()
    tomorrow = (date.today() + timedelta(days=2)).isoformat()
    r = builder.put(
        f"/projects/{pid}/board/stages/{found['id']}", json={"status": "done", "done_on": tomorrow}
    )
    assert r.status_code == 422
    b = builder.post(
        f"/projects/{pid}/board/updates",
        json={"body": "Footings poured and inspected.", "stage_id": found["id"]},
    ).json()
    assert b["updates"][0]["body"] == "Footings poured and inspected." and b["updates"][0]["mine"]
    # Back to under way clears the date.
    b = owner.put(
        f"/projects/{pid}/board/stages/{found['id']}", json={"status": "under_way"}
    ).json()
    assert next(s for s in b["stages"] if s["id"] == found["id"])["done_on"] is None
    # Either adds a stage; only the owner removes one.
    b = builder.post(f"/projects/{pid}/board/stages", json={"title": "Solar and batteries"}).json()
    solar = b["stages"][-1]
    assert solar["title"] == "Solar and batteries"
    assert builder.delete(f"/projects/{pid}/board/stages/{solar['id']}").status_code == 403
    assert owner.delete(f"/projects/{pid}/board/stages/{solar['id']}").status_code == 200
    # Strangers and the losing bidder can't change it.
    assert loser.post(f"/projects/{pid}/board/updates", json={"body": "hi"}).status_code == 403
    assert (
        TestClient(app).post(f"/projects/{pid}/board/updates", json={"body": "hi"}).status_code
        == 401
    )
    # Only the author removes an update.
    upd = b["updates"][0]["id"]
    assert owner.delete(f"/projects/{pid}/board/updates/{upd}").status_code == 403
    assert builder.delete(f"/projects/{pid}/board/updates/{upd}").json()["updates"] == []


def test_payment_warning_signs_for_the_reader(app):
    owner, builder, _, pid = awarded(app)
    builder.post(
        f"/projects/{pid}/board/updates",
        json={"body": "Our bank changed: wire the next payment to the new account below."},
    )
    seen = owner.get(f"/projects/{pid}/board").json()["updates"][0]
    assert seen["scam_flags"], "the owner should be warned"
    assert builder.get(f"/projects/{pid}/board").json()["updates"][0]["scam_flags"] == []


def test_change_orders(app):
    owner, builder, loser, pid = awarded(app)
    b = owner.get(f"/projects/{pid}/board").json()
    assert b["contract"] == {"bid_usd": 185000, "bid_weeks": 20, "changes_usd": 0,
                             "changes_days": 0, "total_usd": 185000, "proposed": 0}  # fmt: skip
    # The builder proposes a change; the owner accepts it.
    b = builder.post(f"/projects/{pid}/board/changes",
                     json={"title": "Metal roof instead of shingles", "cost_usd": 9400,
                           "days": 5, "detail": "Standing seam, 26 gauge."}).json()  # fmt: skip
    roof = b["changes"][0]
    assert roof["status"] == "proposed" and roof["mine"] and b["contract"]["proposed"] == 1
    # The author can't answer their own; strangers and the losing bidder can't touch it.
    r = builder.put(f"/projects/{pid}/board/changes/{roof['id']}", json={"status": "accepted"})
    assert r.status_code == 403
    r = loser.put(f"/projects/{pid}/board/changes/{roof['id']}", json={"status": "accepted"})
    assert r.status_code == 403
    assert loser.post(f"/projects/{pid}/board/changes",
                      json={"title": "Free deck", "cost_usd": 0}).status_code == 403  # fmt: skip
    b = owner.put(f"/projects/{pid}/board/changes/{roof['id']}", json={"status": "accepted"}).json()
    roof = b["changes"][0]
    assert roof["status"] == "accepted" and roof["decided_by"]["id"] == owner.id
    assert b["contract"]["total_usd"] == 194400 and b["contract"]["changes_days"] == 5
    # Decided is final.
    r = owner.put(f"/projects/{pid}/board/changes/{roof['id']}", json={"status": "declined"})
    assert r.status_code == 409
    # The owner proposes a credit; the builder declines it. One the builder withdraws.
    b = owner.post(f"/projects/{pid}/board/changes",
                   json={"title": "Skip the shed", "cost_usd": -6000}).json()  # fmt: skip
    shed = b["changes"][0]
    b = builder.put(
        f"/projects/{pid}/board/changes/{shed['id']}", json={"status": "declined"}
    ).json()
    assert b["contract"]["total_usd"] == 194400
    b = builder.post(f"/projects/{pid}/board/changes",
                     json={"title": "Pay this change by wire to our new account",
                           "cost_usd": 3000}).json()  # fmt: skip
    wire = b["changes"][0]
    # The owner is warned about a payment change; the author isn't.
    seen = next(c for c in owner.get(f"/projects/{pid}/board").json()["changes"]
                if c["id"] == wire["id"])  # fmt: skip
    assert seen["scam_flags"] and wire["scam_flags"] == []
    r = owner.put(f"/projects/{pid}/board/changes/{wire['id']}", json={"status": "withdrawn"})
    assert r.status_code == 403
    b = builder.put(
        f"/projects/{pid}/board/changes/{wire['id']}", json={"status": "withdrawn"}
    ).json()
    assert [c["status"] for c in b["changes"]] == ["withdrawn", "declined", "accepted"]
    assert b["contract"]["total_usd"] == 194400 and b["contract"]["proposed"] == 0
    # A public board shows no change orders or money.
    owner.put(f"/projects/{pid}/board", json={"public": True})
    seen = TestClient(app).get(f"/projects/{pid}/board").json()
    assert seen["changes"] == [] and seen["contract"] is None


def test_photos_are_cleaned_and_private(app):
    owner, builder, loser, pid = awarded(app)
    b = builder.post(f"/projects/{pid}/board/updates", json={"body": "Framing up."}).json()
    upd = b["updates"][0]["id"]
    r = builder.post(
        f"/projects/{pid}/board/updates/{upd}/photos",
        content=jpeg_with_gps(),
        headers={"content-type": "image/jpeg"},
    )
    assert r.status_code == 201
    ph = r.json()["updates"][0]["photos"][0]
    # The owner can't add photos to the builder's update.
    r = owner.post(
        f"/projects/{pid}/board/updates/{upd}/photos",
        content=jpeg_with_gps(),
        headers={"content-type": "image/jpeg"},
    )
    assert r.status_code == 403
    got = owner.get(f"/projects/{pid}/board/photos/{ph}.jpg")
    assert got.status_code == 200 and "private" in got.headers["cache-control"]
    assert not Image.open(io.BytesIO(got.content)).getexif()  # no GPS, camera or time
    assert owner.get(f"/projects/{pid}/board/photos/{ph}_t.jpg").status_code == 200
    # Not for the losing bidder or a stranger while the board is private.
    assert loser.get(f"/projects/{pid}/board/photos/{ph}.jpg").status_code == 404
    assert TestClient(app).get(f"/projects/{pid}/board/photos/{ph}.jpg").status_code == 404
    # A photo id from another board isn't served through this one.
    assert owner.get(f"/projects/{pid}/board/photos/{'0' * 16}.jpg").status_code == 404
    # Public, but the update isn't on the record: its photo stays private; then it's shown.
    owner.put(f"/projects/{pid}/board", json={"public": True})
    assert TestClient(app).get(f"/projects/{pid}/board/photos/{ph}.jpg").status_code == 404
    owner.put(f"/projects/{pid}/board/updates/{upd}", json={"on_record": True})
    assert TestClient(app).get(f"/projects/{pid}/board/photos/{ph}_t.jpg").status_code == 200
    # Deleting the builder's account removes their update photos' files.
    b2 = builder.post(f"/projects/{pid}/board/updates", json={"body": "Roof on."}).json()
    upd2 = b2["updates"][0]["id"]
    ph2 = builder.post(
        f"/projects/{pid}/board/updates/{upd2}/photos",
        content=jpeg_with_gps(),
        headers={"content-type": "image/jpeg"},
    ).json()["updates"][0]["photos"][0]
    assert list(app.state.builds.photos_dir.glob(f"{ph2}*"))
    builder.delete("/me")
    assert not list(app.state.builds.photos_dir.glob(f"{ph2}*"))
    # Deleting the project removes the photo files.
    owner.delete(f"/projects/{pid}")
    assert not list((app.state.builds.photos_dir).glob(f"{ph}*"))


def test_public_board_becomes_the_listings_build_record(app):
    owner, builder, _, pid = awarded(app)
    builder.post(f"/projects/{pid}/board/updates", json={"body": "Final inspection passed."})
    builder.post(f"/projects/{pid}/board/updates", json={"body": "Wire the final payment today."})
    lst = owner.post(
        "/listings",
        json={
            "title": "Cabin on ten acres",
            "kind": "home",
            "lat": 34.5,
            "lon": -112.7,
            "site_id": "site-1",
        },
    ).json()
    other = owner.post(
        "/listings",
        json={
            "title": "Another place",
            "kind": "land",
            "lat": 34.5,
            "lon": -112.7,
            "site_id": "site-2",
        },
    ).json()
    anyone = TestClient(app)
    assert anyone.get(f"/listings/{lst['id']}/record").json() == []  # private so far
    # Only the owner makes it public or marks it finished.
    assert builder.put(f"/projects/{pid}/board", json={"public": True}).status_code == 403
    b = owner.put(f"/projects/{pid}/board", json={"public": True, "finished": True}).json()
    assert b["public"] and b["finished_on"] == date.today().isoformat()
    rec = anyone.get(f"/listings/{lst['id']}/record").json()
    assert len(rec) == 1 and rec[0]["role"] == "viewer"
    assert rec[0]["builder"]["id"] == builder.id and len(rec[0]["stages"]) == len(DEFAULT_STAGES)
    # Updates are working notes: none is on the record until the owner puts it there.
    assert rec[0]["updates"] == []
    upd = next(u["id"] for u in b["updates"] if u["body"] == "Final inspection passed.")
    assert (
        builder.put(f"/projects/{pid}/board/updates/{upd}", json={"on_record": True}).status_code
        == 403
    )
    owner.put(f"/projects/{pid}/board/updates/{upd}", json={"on_record": True})
    rec = anyone.get(f"/listings/{lst['id']}/record").json()
    assert [u["body"] for u in rec[0]["updates"]] == ["Final inspection passed."]
    assert anyone.get(f"/listings/{other['id']}/record").json() == []  # another site
    assert anyone.get(f"/projects/{pid}/board").status_code == 200
    # A stranger listing the same site doesn't get the owner's record.
    stranger = person(app, "str@example.com")
    theirs = stranger.post(
        "/listings",
        json={
            "title": "Same land, wrong lister",
            "kind": "home",
            "lat": 34.5,
            "lon": -112.7,
            "site_id": "site-1",
        },
    ).json()
    assert anyone.get(f"/listings/{theirs['id']}/record").json() == []
    # Private again: gone from the listing.
    owner.put(f"/projects/{pid}/board", json={"public": False})
    assert anyone.get(f"/listings/{lst['id']}/record").json() == []
