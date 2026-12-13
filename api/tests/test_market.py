"""The directory and listings: who shows up (only people who opt in, email only if shown),
posting and changing listings (only the poster), the Fair Housing screen, and the examples."""

import pytest
from fastapi.testclient import TestClient

from app.examples import EXAMPLE_LISTINGS, EXAMPLE_PEOPLE
from app.main import create_app

PW = "correct horse battery"
SPOT = {"lat": 34.505, "lon": -112.69}


@pytest.fixture
def api(settings):
    with TestClient(create_app(settings)) as c:
        yield c


def join(api, email: str, role: str, **profile):
    api.cookies.clear()
    r = api.post(
        "/auth/signup", json={"email": email, "password": PW, "name": email[:4], "role": role}
    )
    assert r.status_code == 201
    if profile:
        assert api.put("/me", json=profile).status_code == 200
    return r.json()["id"]


def test_only_people_who_opt_in_are_listed_with_what_they_chose(api):
    join(api, "hide@example.com", "builder", builder={"trades": ["Framing"]})
    agent = join(
        api, "rowa@example.com", "agent",
        agent={"brokerage": "Valley Realty", "licence": "RRE-1", "licence_state": "MT"},
        public={"listed": True, "area": "Bozeman", "phone": "406-555-0100"},
    )  # fmt: skip
    regular = join(
        api, "okon@example.com", "regular",
        public={"listed": True, "state": "ID", "interests": ["buying"], "show_email": True},
    )  # fmt: skip
    people = api.get("/directory", params={"examples": False}).json()
    assert {p["id"] for p in people} == {agent, regular}
    a = next(p for p in people if p["id"] == agent)
    assert (a["type"], a["brokerage"], a["licence"], a["state"]) == (
        "agent",
        "Valley Realty",
        "RRE-1",
        "MT",
    )
    assert a["email"] is None and a["phone"] == "406-555-0100"  # email hidden unless shown
    r = next(p for p in people if p["id"] == regular)
    assert r["email"] == "okon@example.com" and r["interests"] == ["buying"]
    only_agents = api.get("/directory", params={"type": "agent", "examples": False}).json()
    assert [p["id"] for p in only_agents] == [agent]
    assert api.get("/directory", params={"q": "valley", "examples": False}).json()[0]["id"] == agent
    assert api.get(f"/directory/{agent}").json()["name"] == "rowa"


def test_designers_and_suppliers(api):
    # An architect needs a licence to be listed (the title is licensed in every state); a
    # building designer doesn't. A supplier needs the business's name.
    join(api, "arch@example.com", "designer", designer={"discipline": "architect", "firm": "A+B"})
    r = api.put("/me", json={"public": {"listed": True}})
    assert r.status_code == 422 and "Architects are licensed" in r.json()["detail"]
    r = api.put("/me", json={
        "designer": {"discipline": "architect", "firm": "A+B Studio", "licence": "ARC-77",
                     "licence_state": "MT", "services": ["Custom homes"]},
        "public": {"listed": True},
    })  # fmt: skip
    assert r.status_code == 200
    # Montana has no open record of architects' licences: shown as entered, not checked.
    assert r.json()["designer"]["licence_check"]["status"] == "no_source"
    arch = r.json()["id"]
    bd = join(api, "draf@example.com", "designer",
              designer={"discipline": "designer", "services": ["Permit drawings"]},
              public={"listed": True, "state": "AZ"})  # fmt: skip
    join(api, "lumb@example.com", "supplier", supplier={"supplies": ["Lumber"]})
    r = api.put("/me", json={"public": {"listed": True}})
    assert r.status_code == 422 and "business" in r.json()["detail"]
    sup = join(api, "yard@example.com", "supplier",
               supplier={"business": "Pine Yard", "supplies": ["Lumber", "Trusses"],
                         "delivers": True, "area": "Yavapai County"},
               public={"listed": True})  # fmt: skip
    people = {p["id"]: p for p in api.get("/directory", params={"examples": False}).json()}
    assert set(people) == {arch, bd, sup}
    a = people[arch]
    assert (a["discipline"], a["firm"], a["licence"], a["licence_state"], a["state"]) == (
        "architect", "A+B Studio", "ARC-77", "MT", "MT"
    )  # fmt: skip
    assert a["licence_status"] == "no_source" and a["trades"] == ["Custom homes"]
    s = people[sup]
    assert (s["firm"], s["delivers"], s["trades"], s["area"]) == (
        "Pine Yard", True, ["Lumber", "Trusses"], "Yavapai County"
    )  # fmt: skip
    only = api.get("/directory", params={"type": "supplier", "examples": False}).json()
    assert [p["id"] for p in only] == [sup]
    found = api.get("/directory", params={"q": "trusses", "examples": False}).json()
    assert [p["id"] for p in found] == [sup]
    found = api.get("/directory", params={"q": "permit", "examples": False}).json()
    assert [p["id"] for p in found] == [bd]


def test_a_listing_says_when_its_site_has_a_scan(api):
    plain = api.post("/sites", json={"name": "No scan", **SPOT}).json()
    scanned = api.post("/sites", json={"name": "Scanned", **SPOT}).json()
    api.patch(f"/sites/{scanned['id']}", json={"splat_url": "/files/splats/prescott.spz"})
    join(api, "scan@example.com", "regular")
    a = api.post("/listings", json={"title": "Plain", "kind": "land", "site_id": plain["id"],
                                    **SPOT}).json()  # fmt: skip
    b = api.post("/listings", json={"title": "Walk it", "kind": "land",
                                    "site_id": scanned["id"], **SPOT}).json()  # fmt: skip
    assert not a["scan"] and api.get(f"/listings/{b['id']}").json()["scan"]
    found = api.get("/listings", params={"scan": True}).json()
    assert [x["id"] for x in found] == [b["id"]]  # no example has a scan
    # Taking the scan off the site takes it off the listing.
    api.patch(f"/sites/{scanned['id']}", json={"splat_url": None})
    assert not api.get(f"/listings/{b['id']}").json()["scan"]


def test_examples_come_badged_and_can_be_left_out(api):
    people = api.get("/directory").json()
    assert len(people) == len(EXAMPLE_PEOPLE) and all(p["example"] for p in people)
    assert {p["type"] for p in people} == {"builder", "agent", "regular", "designer", "supplier"}
    listings = api.get("/listings").json()
    active = [x for x in EXAMPLE_LISTINGS if x.status in ("active", "pending")]
    assert len(listings) == len(active) and all(x["example"] for x in listings)
    assert all("Not for sale" in x["description"] for x in listings)
    assert all("EXAMPLE" in (p["licence"] or "EXAMPLE") for p in people)
    assert api.get("/listings", params={"examples": False}).json() == []
    assert api.get("/listings/ex-l1").json()["lister"]["name"] == "Rowan Ellery"


def test_post_change_and_remove_a_listing(api):
    assert (
        api.post("/listings", json={"title": "Ten acres", "kind": "land", **SPOT}).status_code
        == 401
    )
    me = join(api, "hal@example.com", "regular")
    r = api.post("/listings", json={
        "title": "Ten acres", "kind": "land", "price_usd": 85000, "acres": 10, "state": "AZ",
        "place": "Near Skull Valley, AZ", "site_id": "abc-123", **SPOT,
    })  # fmt: skip
    assert r.status_code == 201
    lid = r.json()["id"]
    assert r.json()["lister"]["id"] == me and r.json()["example"] is False
    found = api.get("/listings", params={"state": "AZ", "max_price": 100000, "examples": False})
    assert [x["id"] for x in found.json()] == [lid]
    assert api.get("/listings", params={"min_price": 90000, "examples": False}).json() == []
    # Someone else can't change it.
    join(api, "other@example.com", "regular")
    body = {"title": "Mine now", "kind": "land", **SPOT}
    assert api.put(f"/listings/{lid}", json=body).status_code == 403
    assert api.delete(f"/listings/{lid}").status_code == 403
    # The poster can; a sold listing drops out of the default list.
    api.cookies.clear()
    api.post("/auth/login", json={"email": "hal@example.com", "password": PW})
    sold = {"title": "Ten acres", "kind": "land", "status": "sold", **SPOT}
    assert api.put(f"/listings/{lid}", json=sold).json()["status"] == "sold"
    assert api.get("/listings", params={"examples": False}).json() == []
    closed = api.get("/listings", params={"examples": False, "include_closed": True}).json()
    assert [x["id"] for x in closed] == [lid]
    assert api.delete(f"/listings/{lid}").status_code == 204
    assert api.get(f"/listings/{lid}").status_code == 404


@pytest.mark.parametrize(
    "text", ["Adults only, quiet road", "No children please", "Christians only"]
)
def test_wording_about_who_may_buy_is_refused(api, text):
    join(api, "fh@example.com", "regular")
    r = api.post(
        "/listings", json={"title": "Five acres", "kind": "land", "description": text, **SPOT}
    )
    assert r.status_code == 422 and "3604(c)" in r.text


def test_a_deleted_account_takes_its_listings(api):
    join(api, "gone@example.com", "agent", agent={"licence": "SA1", "licence_state": "AZ"},
         public={"listed": True})  # fmt: skip
    lid = api.post("/listings", json={"title": "Lot", "kind": "land", **SPOT}).json()["id"]
    assert api.delete("/me").status_code == 204
    assert api.get(f"/listings/{lid}").status_code == 404
    assert api.get("/directory", params={"examples": False}).json() == []
