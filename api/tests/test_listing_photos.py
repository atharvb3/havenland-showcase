"""Listing photos: only the lister adds them, each is re-encoded without its EXIF (no GPS),
scaled with a thumbnail, up to 12, the first is the cover, and they go with the listing."""

import io

import pytest
from fastapi.testclient import TestClient
from PIL import Image

from app import market as mk
from app.main import create_app

PW = "correct horse battery"
SPOT = {"title": "Ten acres", "kind": "land", "lat": 34.5, "lon": -112.7}


def phone_photo(w=4000, h=3000) -> bytes:
    """A JPEG with GPS in its EXIF, as a phone takes it."""
    im = Image.new("RGB", (w, h), (120, 160, 90))
    exif = Image.Exif()
    exif[0x8825] = {1: "N", 2: (34.0, 30.0, 0.0), 3: "W", 4: (112.0, 41.0, 0.0)}  # GPS IFD
    exif[0x010F] = "PhoneMaker"
    buf = io.BytesIO()
    im.save(buf, format="JPEG", exif=exif.tobytes())
    return buf.getvalue()


@pytest.fixture
def api(settings):
    with TestClient(create_app(settings)) as c:
        yield c


def sign_up(api, email):
    api.cookies.clear()
    api.post(
        "/auth/signup", json={"email": email, "password": PW, "name": "Hal", "role": "regular"}
    )


def test_a_photo_loses_its_gps_and_gets_a_thumbnail(api, settings):
    raw = phone_photo()
    assert Image.open(io.BytesIO(raw)).getexif().get_ifd(0x8825)  # the GPS is there going in
    sign_up(api, "hal@example.com")
    lid = api.post("/listings", json=SPOT).json()["id"]
    r = api.post(f"/listings/{lid}/photos", content=raw, headers={"Content-Type": "image/jpeg"})
    assert r.status_code == 201
    pid = r.json()["photos"][0]
    big = api.get(f"/listing-photos/{pid}.jpg")
    thumb = api.get(f"/listing-photos/{pid}_t.jpg")
    assert big.status_code == 200 and big.headers["content-type"] == "image/jpeg"
    im = Image.open(io.BytesIO(big.content))
    assert max(im.size) == mk.PHOTO_SIDE and len(im.getexif()) == 0  # no EXIF at all
    assert max(Image.open(io.BytesIO(thumb.content)).size) == mk.THUMB_SIDE
    assert api.get(f"/listings/{lid}").json()["photos"] == [pid]


def test_only_the_lister_and_up_to_twelve(api, monkeypatch):
    sign_up(api, "hal@example.com")
    lid = api.post("/listings", json=SPOT).json()["id"]
    small = phone_photo(64, 48)
    jpeg = {"Content-Type": "image/jpeg"}
    monkeypatch.setattr(mk, "MAX_PHOTOS", 2)
    ids = [api.post(f"/listings/{lid}/photos", content=small, headers=jpeg).json()["photos"][-1]
           for _ in range(2)]  # fmt: skip
    assert api.post(f"/listings/{lid}/photos", content=small, headers=jpeg).status_code == 409
    assert api.post(f"/listings/{lid}/photos", content=b"not a photo",
                    headers=jpeg).status_code in (409, 422)  # fmt: skip
    # Make the second the cover, then remove the first.
    assert api.post(f"/listings/{lid}/photos/{ids[1]}/cover").json()["photos"] == [ids[1], ids[0]]
    assert api.delete(f"/listings/{lid}/photos/{ids[0]}").json()["photos"] == [ids[1]]
    assert api.get(f"/listing-photos/{ids[0]}.jpg").status_code == 404
    # Someone else can't add or remove.
    sign_up(api, "other@example.com")
    assert api.post(f"/listings/{lid}/photos", content=small, headers=jpeg).status_code == 403
    assert api.delete(f"/listings/{lid}/photos/{ids[1]}").status_code == 403
    assert api.post(f"/listings/{lid}/photos", content=small,
                    headers={"Content-Type": "text/plain"}).status_code == 415  # fmt: skip


def test_photos_go_with_the_listing(api, settings):
    sign_up(api, "hal@example.com")
    lid = api.post("/listings", json=SPOT).json()["id"]
    r = api.post(f"/listings/{lid}/photos", content=phone_photo(64, 48),
                 headers={"Content-Type": "image/jpeg"})  # fmt: skip
    pid = r.json()["photos"][0]
    assert (settings.data_dir / "listing_photos" / f"{pid}.jpg").exists()
    api.delete(f"/listings/{lid}")
    assert not (settings.data_dir / "listing_photos" / f"{pid}.jpg").exists()
    assert api.get("/listing-photos/../accounts.sqlite").status_code == 404
