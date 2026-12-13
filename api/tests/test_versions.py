"""Layout versions: named copies of a layout, per site frame and per sandbox."""

import pytest
from fastapi.testclient import TestClient

from app.main import create_app
from app.store import Store
from tests.conftest import LAT, LON


@pytest.fixture
def api(settings):
    with TestClient(create_app(settings)) as c:
        yield c


def layout(block_id: str, x: float = 0) -> dict:
    return {"blocks": [{"id": block_id, "type": "cabin", "position": [x, 0, 0]}]}


def test_versions_are_kept_per_frame_newest_first(api):
    sid = api.post("/sites", json={"name": "V", "lat": LAT, "lon": LON}).json()["id"]
    base = f"/sites/{sid}/layout/versions"
    assert api.get(base, params={"frame": "land"}).json() == []
    a = api.post(base, params={"frame": "land"}, json={"name": "Barn east", "layout": layout("a")})
    assert a.status_code == 201
    b = api.post(base, params={"frame": "land"}, json={"name": "Barn west", "layout": layout("b")})
    listed = api.get(base, params={"frame": "land"}).json()
    assert [v["name"] for v in listed] == ["Barn west", "Barn east"]
    assert listed[0]["layout"]["blocks"][0]["id"] == "b" and listed[0]["id"] == b.json()["id"]
    # The scan frame keeps its own.
    assert api.get(base).json() == []
    # Deleting one leaves the other; a second delete is a 404.
    url = f"{base}/{a.json()['id']}"
    assert api.delete(url, params={"frame": "land"}).status_code == 204
    assert api.delete(url, params={"frame": "land"}).status_code == 404
    assert [v["name"] for v in api.get(base, params={"frame": "land"}).json()] == ["Barn west"]
    # A version of another frame can't be deleted through this one.
    assert api.delete(f"{base}/{b.json()['id']}").status_code == 404


def test_a_version_needs_a_name_and_a_valid_layout(api):
    sid = api.post("/sites", json={"name": "V", "lat": LAT, "lon": LON}).json()["id"]
    base = f"/sites/{sid}/layout/versions"
    assert api.post(base, json={"name": "", "layout": layout("a")}).status_code == 422
    bad = {"blocks": [{"id": "a", "type": "castle", "position": [0, 0, 0]}]}
    assert api.post(base, json={"name": "x", "layout": bad}).status_code == 422
    assert api.get("/sites/nope/layout/versions").status_code == 404


def test_versions_are_capped_and_go_with_the_site(api, settings):
    sid = api.post("/sites", json={"name": "V", "lat": LAT, "lon": LON}).json()["id"]
    base = f"/sites/{sid}/layout/versions"
    for i in range(Store.MAX_VERSIONS):
        assert api.post(base, json={"name": f"v{i}", "layout": layout("a", i)}).status_code == 201
    full = api.post(base, json={"name": "one more", "layout": layout("a")})
    assert full.status_code == 409 and "delete one" in full.json()["detail"]
    api.delete(f"/sites/{sid}")
    store = Store(settings.data_dir / "havenland.sqlite")
    try:
        assert store.list_versions(sid, "site") == []
    finally:
        store.close()


def test_sandbox_versions(api):
    box = api.post("/sandboxes", json={"name": "Play"}).json()["id"]
    base = f"/sandboxes/{box}/layout/versions"
    v = api.post(base, json={"name": "First go", "layout": layout("a", 3)}).json()
    assert api.get(base).json()[0]["layout"]["blocks"][0]["position"] == [3, 0, 0]
    assert api.delete(f"{base}/{v['id']}").status_code == 204
    assert api.get(base).json() == []
