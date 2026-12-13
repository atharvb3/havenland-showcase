"""Photos on notes: uploaded as the request body, kept under data/photos, served back."""

import pytest
from fastapi.testclient import TestClient

from app.main import create_app
from tests.conftest import LAT, LON

# The smallest valid PNG: a 1 x 1 transparent pixel.
PNG = bytes.fromhex(
    "89504e470d0a1a0a0000000d4948445200000001000000010806000000"
    "1f15c4890000000d49444154789c6360000002000154a24f5d0000000049454e44ae426082"
)


@pytest.fixture
def api(settings):
    with TestClient(create_app(settings)) as c:
        yield c


def test_a_photo_is_kept_and_served_and_goes_with_the_site(api, settings):
    sid = api.post("/sites", json={"name": "P", "lat": LAT, "lon": LON}).json()["id"]
    res = api.post(f"/sites/{sid}/photos", content=PNG, headers={"Content-Type": "image/png"})
    assert res.status_code == 201
    url = res.json()["url"]
    assert url.startswith(f"/files/photos/{sid}/") and url.endswith(".png")
    assert api.get(url).content == PNG
    # A note can carry it; a path that isn't one of ours is refused.
    note = {"id": "n", "type": "note", "text": "The spring",
            "shape": {"kind": "ellipse", "x": 0, "z": 0, "w": 3, "d": 3, "rot": 0}}  # fmt: skip
    ok = api.put(f"/sites/{sid}/layout", params={"frame": "land"},
                 json={"land_edits": [{**note, "photo": url}]})  # fmt: skip
    assert ok.status_code == 200
    elsewhere = {**note, "photo": "https://example.com/x.png"}
    bad = api.put(
        f"/sites/{sid}/layout", params={"frame": "land"}, json={"land_edits": [elsewhere]}
    )
    assert bad.status_code == 422
    api.delete(f"/sites/{sid}")
    assert not (settings.data_dir / "photos" / sid).exists()


def test_only_images_of_a_sane_size(api):
    sid = api.post("/sites", json={"name": "P", "lat": LAT, "lon": LON}).json()["id"]
    base = f"/sites/{sid}/photos"
    assert api.post(base, content=b"hi", headers={"Content-Type": "text/plain"}).status_code == 415
    assert api.post(base, content=b"", headers={"Content-Type": "image/jpeg"}).status_code == 422
    big = b"0" * (8 * 1024 * 1024 + 1)
    assert api.post(base, content=big, headers={"Content-Type": "image/jpeg"}).status_code == 413
    assert (
        api.post(
            "/sites/nope/photos", content=PNG, headers={"Content-Type": "image/png"}
        ).status_code
        == 404
    )
