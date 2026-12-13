"""The listing draft: the site's facts plus the lister's price and acres, numbers checked against
them, and a sentence about who should buy taken out (Ollama mocked)."""

from app import listing_ai as la


def test_the_listers_figures_join_the_facts_without_the_site_name():
    facts = ["Site name: Smith 40", "Elevation: 1517.2 m (source: USGS)"]
    out = la.listing_facts(facts, la.DraftIn(site_id="s1", kind="land", price_usd=129000, acres=36))
    assert "Site name: Smith 40" not in out
    assert "Asking price, the lister's own: $129,000" in out
    assert "Acres, the lister's own figure: 36" in out and "What's for sale: bare land" in out


def test_a_sentence_about_who_should_buy_is_taken_out():
    text = "Thirty-six quiet acres with a level building site. Perfect for a Christian family only."
    kept, gone = la.fair_housing(text)
    assert kept == "Thirty-six quiet acres with a level building site."
    assert gone and "Christian" in gone[0]
    same, none = la.fair_housing("Thirty-six quiet acres.")
    assert same == "Thirty-six quiet acres." and none == []


async def test_draft_checks_numbers_against_the_facts(client, settings):
    import json

    import httpx
    import respx

    facts = ["Elevation: 1517.2 m (source: USGS)", "Slope: 4.2° mean (source: OpenTopography)"]
    stray = "Quiet land at 1517.2 m with a gentle 4.2° slope and 3 springs."
    fixed = "Quiet land at 1517.2 m with a gentle 4.2° slope."
    with respx.mock as router:
        router.get("http://127.0.0.1:11434/api/tags").respond(
            json={"models": [{"name": "qwen3.8:27b", "size": 17_000_000_000}]}
        )
        chat = router.post("http://127.0.0.1:11434/api/chat").mock(
            side_effect=[
                httpx.Response(200, json={"message": {"content": stray}}),
                httpx.Response(200, json={"message": {"content": fixed}}),
            ]
        )
        d = await la.draft_listing(client, settings, facts, la.DraftIn(site_id="s1"))
    assert d.text == fixed and d.attempts == 2 and d.removed_numbers == []
    second = json.loads(chat.calls[1].request.content)["messages"][-1]["content"]
    assert "These numbers are not in the facts: 3" in second
