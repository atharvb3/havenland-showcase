"""Reading scanned deeds, plats and listings: pages that are pictures, not text.

A PDF page with almost no text layer is a scan. Its picture is taken out of the PDF (pypdf;
scans hold one image a page), scaled to at most MAX_SIDE pixels, and a local vision model
(Ollama, qwen2.5vl:7b, Apache-2.0) transcribes it word for word. A photo of a document (JPEG or
PNG) goes the same way. The transcription then goes through the same reader as pasted text
(app/intake.py), so parcel numbers, acres and the legal description come out of it.

A model can misread a digit. Everything read from a scan is marked so, with the pages, and the
person checks each call against the document before plotting it; nothing is plotted for them.
Free and local: the pictures never leave the machine.
"""

import base64
import io

import httpx

from app.brief import gpu_option
from app.config import Settings

VISION_MODEL = "qwen2.5vl:7b"
MAX_SIDE = 1600  # pixels: enough for a deed's small type, small enough to read in seconds
MAX_PAGES = 8  # scanned pages read per document (each takes several seconds)
SCAN_CHARS = 40  # a page with fewer characters of text than this is a picture
TIMEOUT_S = 240.0

PROMPT = """Transcribe every word and number on this page exactly as printed, line by line, in
reading order. Keep bearings exactly (for example N 45°30'15" E), distances with their units,
parcel and lot numbers, section-township-range, acreage, and road names. Copy, don't summarise
or explain. Write [illegible] for anything you can't read. Output only the transcription."""


class VisionUnavailable(Exception):
    pass


def to_png(data: bytes) -> bytes:
    """Any image Pillow reads, as a PNG no larger than MAX_SIDE on its long side."""
    from PIL import Image

    im = Image.open(io.BytesIO(data))
    im = im.convert("L") if im.mode not in ("L", "RGB") else im
    im.thumbnail((MAX_SIDE, MAX_SIDE))
    out = io.BytesIO()
    im.save(out, format="PNG")
    return out.getvalue()


def scanned_pages(pdf: bytes) -> tuple[list[str], list[tuple[int, bytes]]]:
    """(each page's text layer, [(page number, picture) for pages that are scans])."""
    from pypdf import PdfReader

    reader = PdfReader(io.BytesIO(pdf))
    texts: list[str] = []
    scans: list[tuple[int, bytes]] = []
    for i, page in enumerate(reader.pages[:200], start=1):
        text = page.extract_text() or ""
        texts.append(text)
        if len(text.strip()) >= SCAN_CHARS or len(scans) >= MAX_PAGES:
            continue
        try:
            images = list(page.images)
        except Exception:  # noqa: BLE001 - an image pypdf can't decode: no picture for this page
            images = []
        if images:
            biggest = max(images, key=lambda im: len(im.data))
            try:
                scans.append((i, to_png(biggest.data)))
            except Exception:  # noqa: BLE001 - an image Pillow can't open is skipped
                continue
    return texts, scans


async def vision_model(client: httpx.AsyncClient, settings: Settings) -> str:
    try:
        tags = (await client.get(f"{settings.ollama_url}/api/tags", timeout=10)).json()
    except (httpx.HTTPError, ValueError) as err:
        raise VisionUnavailable("Ollama isn't running: start it to read scans") from err
    names = {m.get("name") for m in tags.get("models", [])}
    if VISION_MODEL not in names:
        raise VisionUnavailable(
            f"Reading scans needs the local vision model: run `ollama pull {VISION_MODEL}`"
        )
    return VISION_MODEL


async def transcribe(client: httpx.AsyncClient, settings: Settings, png: bytes) -> str:
    model = await vision_model(client, settings)
    res = await client.post(
        f"{settings.ollama_url}/api/chat",
        json={
            "model": model,
            "messages": [
                {"role": "user", "content": PROMPT, "images": [base64.b64encode(png).decode()]}
            ],
            "stream": False,
            "options": {"temperature": 0, "num_ctx": 8192, **gpu_option(settings)},
        },
        timeout=TIMEOUT_S,
    )
    res.raise_for_status()
    return (res.json().get("message") or {}).get("content", "").strip()
