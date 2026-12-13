"""Scanned documents: a page that's a picture goes to the local vision model (mocked here), its
transcription through the same reader as pasted text, marked as read from a scan; a missing
model is said, not guessed around."""

import io
import json

import respx
from fastapi.testclient import TestClient
from PIL import Image

from app import ocr
from app.main import create_app

OLLAMA = "http://127.0.0.1:11434"
READ = (
    "WARRANTY DEED\nParcel No. 403-27-118B Yavapai County, Arizona\ncontaining 4.62 acres\n"
    "BEGINNING at the Southwest corner of said Section 14;\nthence N 00°14'22\" E, 418.06 feet;\n"
    "thence S 89°41'10\" E, 482.30 feet;\nthence S 00°14'22\" W, 420.75 feet;\n"
    "thence N 89°22'03\" W, 482.31 feet to the POINT OF BEGINNING."
)


def scan_pdf() -> bytes:
    """An image-only PDF, as a scanner makes."""
    out = io.BytesIO()
    Image.new("RGB", (850, 1100), "white").save(out, format="PDF")
    return out.getvalue()


def photo() -> bytes:
    out = io.BytesIO()
    Image.new("RGB", (3000, 2000), "white").save(out, format="JPEG")
    return out.getvalue()


def mock(router, models=(ocr.VISION_MODEL, "qwen3.8:27b")):
    router.get(f"{OLLAMA}/api/tags").respond(json={"models": [{"name": m} for m in models]})
    return router.post(f"{OLLAMA}/api/chat").respond(json={"message": {"content": READ}})


def test_a_scanned_pdf_is_read_by_the_vision_model(settings):
    with respx.mock(assert_all_called=False) as router, TestClient(create_app(settings)) as api:
        chat = mock(router)
        r = api.post("/intake/pdf", content=scan_pdf(), headers={"Content-Type": "application/pdf"})
    body = r.json()
    assert r.status_code == 200 and body["scanned_pages"] == [1]
    assert body["scan_model"] == ocr.VISION_MODEL and "403-27-118B" in body["scan_text"]
    assert [p["value"] for p in body["parcel_numbers"]] == ["403-27-118B"]
    assert body["calls"] == 4 and "check each number" in body["note"]
    sent = json.loads(chat.calls[0].request.content)
    assert sent["model"] == ocr.VISION_MODEL and sent["messages"][0]["images"]


def test_a_photo_is_scaled_and_read(settings):
    with respx.mock(assert_all_called=False) as router, TestClient(create_app(settings)) as api:
        chat = mock(router)
        r = api.post("/intake/image", content=photo(), headers={"Content-Type": "image/jpeg"})
    assert r.status_code == 200 and r.json()["acres"][0]["value"] == "4.62"
    png = json.loads(chat.calls[0].request.content)["messages"][0]["images"][0]
    import base64

    im = Image.open(io.BytesIO(base64.b64decode(png)))
    assert max(im.size) == ocr.MAX_SIDE  # scaled down from 3000 px


def test_without_the_vision_model_it_says_how_to_get_it(settings):
    with respx.mock(assert_all_called=False) as router, TestClient(create_app(settings)) as api:
        mock(router, models=("qwen3.8:27b",))
        r = api.post("/intake/pdf", content=scan_pdf(), headers={"Content-Type": "application/pdf"})
    body = r.json()
    assert body["scanned_pages"] == [] and f"ollama pull {ocr.VISION_MODEL}" in body["note"]
    with TestClient(create_app(settings)) as api:
        bad = api.post("/intake/image", content=b"x", headers={"Content-Type": "text/plain"})
    assert bad.status_code == 415
