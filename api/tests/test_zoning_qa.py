"""Zoning questions answered from the ordinance's words: the right ordinance for the place, the
passages found by meaning and by the buyer's words, quotes checked against the page, numbers
checked against the quotes, and no answer shown that can't be checked (Ollama mocked)."""

import json

import httpx
import pytest
import respx

from app import zoning_qa as zq
from app.zoning import Zoning

OLLAMA = "http://127.0.0.1:11434"
EIGHT = {"page": 2, "text": "Number of chickens limited to eight (8) per lot."}
PAGES = [
    "Table of contents",
    "Section 410.G Farm animals. Non-commercial keeping of chickens on lots less than seventy "
    "thousand (70,000) square feet. (1) Number of chickens limited to eight (8) per lot.",
    "Section 537 Accessory dwelling units (ADUs) are a permitted use on any lot or parcel in "
    "zoning districts where a single-family dwelling is allowed.",
]


@pytest.fixture
def setup(settings, monkeypatch):
    folder = settings.data_dir / "ordinances"
    folder.mkdir(parents=True)
    (folder / "yavapai.pdf").write_bytes(b"%PDF-1.4 test")
    monkeypatch.setattr(zq, "pages_of", lambda pdf: PAGES)

    async def zoning(client, lat, lon):
        return Zoning(status="zoned", county="Yavapai County", district="R1L-175",
                      retrieved_at="now")  # fmt: skip

    monkeypatch.setattr(zq, "zoning_at", zoning)
    return settings


def vec(text: str) -> list[float]:
    """A toy embedding: which of three topics the text is about."""
    t = text.lower()
    return [float("chicken" in t), float("dwelling" in t or "guest" in t), 0.1]


def mock_ollama(router, answers: list[dict]):
    router.get(f"{OLLAMA}/api/tags").respond(
        json={"models": [{"name": "qwen3.8:27b", "size": 17_000_000_000}]}
    )
    router.post(f"{OLLAMA}/api/embed").mock(
        side_effect=lambda req: httpx.Response(
            200, json={"embeddings": [vec(t) for t in json.loads(req.content)["input"]]}
        )
    )
    chat = router.post(f"{OLLAMA}/api/chat").mock(
        side_effect=[
            httpx.Response(200, json={"message": {"content": json.dumps(a)}}) for a in answers
        ]
    )
    return chat


async def test_a_quoted_answer_is_checked_against_the_page(client, setup):
    good = {"answered": True, "answer": "Up to 8 chickens on a lot under 70,000 square feet.",
            "quotes": [EIGHT]}  # fmt: skip
    with respx.mock as router:
        chat = mock_ollama(router, [good])
        a = await zq.ask(client, setup, 34.68, -112.53, "How many chickens can I keep?")
    assert a.status == "answered" and a.district == "R1L-175"
    assert a.quotes[0].page == 2 and a.quotes[0].url.endswith("#page=2")
    assert a.pages[0] == 2  # the chicken page found first
    sent = json.loads(chat.calls[0].request.content)["messages"][1]["content"]
    assert "zoning district R1L-175" in sent and "[Excerpt 1, page 2]" in sent
    # The index is kept for the next question.
    assert (setup.data_dir / "ordinances" / "yavapai.index.json").exists()


async def test_a_made_up_quote_isnt_shown_as_an_answer(client, setup):
    made_up = {"answered": True, "answer": "Up to 12 chickens.",
               "quotes": [{"page": 2, "text": "Twelve chickens on any lot."}]}  # fmt: skip
    with respx.mock as router:
        mock_ollama(router, [made_up, made_up])
        a = await zq.ask(client, setup, 34.68, -112.53, "How many chickens?")
    assert a.status == "unverified" and a.answer is None and a.pages


async def test_a_number_not_in_the_quotes_goes_back_then_is_removed(client, setup):
    stray = {"answered": True, "answer": "Up to 8 chickens, and 3 roosters.",
             "quotes": [EIGHT]}  # fmt: skip
    with respx.mock as router:
        chat = mock_ollama(router, [stray, stray])
        a = await zq.ask(client, setup, 34.68, -112.53, "Chickens?")
    assert chat.call_count == 2 and a.removed_numbers == ["3"]
    assert "[number removed] roosters" in a.answer


async def test_not_in_the_text_and_no_ordinance(client, setup, monkeypatch):
    with respx.mock as router:
        mock_ollama(router, [{"answered": False, "answer": "", "quotes": []}])
        a = await zq.ask(client, setup, 34.68, -112.53, "What's the speed limit?")
    assert a.status == "not_in_text" and a.pages

    async def elsewhere(client, lat, lon):
        return Zoning(status="zoned", county="Coconino County", retrieved_at="now")

    monkeypatch.setattr(zq, "zoning_at", elsewhere)
    a = await zq.ask(client, setup, 35.2, -111.6, "Chickens?")
    assert a.status == "no_ordinance"


def test_the_buyers_words_find_the_ordinances():
    words = zq.keywords("Can I put a guest house and an RV on my land?")
    assert "accessory dwelling" in words and "recreational vehicle" in words
    assert "can" not in words and "land" in words


def test_which_ordinance_governs():
    z = lambda **k: Zoning(status="zoned", retrieved_at="now", **k)  # noqa: E731
    assert zq.docs_for(z(county="Yavapai County")) == ["yavapai"]
    assert zq.docs_for(z(county="Baxter County", jurisdiction="City of Mountain Home")) == [
        "mountain_home"
    ]
    assert zq.docs_for(z(county="Baxter County", jurisdiction="Baxter County")) == ["baxter"]
    assert zq.docs_for(
        z(county="Gallatin County", jurisdiction="Bridger Canyon Zoning District (Gallatin County)")
    ) == ["bridger"]
    assert zq.docs_for(z(county="Gallatin County", jurisdiction="Gallatin County")) == []
