"""The AI Architect's three options, with Ollama mocked: kept when valid, fixed when not."""

import copy
import json

import httpx
import pytest
import respx
from fastapi.testclient import TestClient

from app.main import create_app
from app.plan_ai import EXAMPLE_BRIEF, OPTION_COUNT

OLLAMA = "http://127.0.0.1:11434"


def reply(obj: dict) -> httpx.Response:
    content = json.dumps(obj)
    return httpx.Response(200, json={"message": {"role": "assistant", "content": content}})


def brief(name: str, width: float, sunny=False, extra_room=False) -> dict:
    b = copy.deepcopy(EXAMPLE_BRIEF)
    b["name"], b["width"], b["large_south_windows"] = name, width, sunny
    if extra_room:
        b["rows"][2]["rooms"].append({"name": "Office", "type": "office", "width": 3})
    return b


COMPACT = {"idea": "A tight, economical box", "brief": brief("Compact house", 9.5)}
SUNNY = {"idea": "Living spaces strung along the sun", "brief": brief("Sun house", 12, True)}
ROOMY = {"idea": "Room to grow, with a study", "brief": brief("Roomy house", 13, extra_room=True)}
CRAMPED = copy.deepcopy(ROOMY)
CRAMPED["brief"]["rows"][1]["depth"] = 0.5  # a 0.5 m hall


@pytest.fixture
def api(settings):
    with respx.mock(assert_all_called=False) as router:
        router.get(f"{OLLAMA}/api/tags").respond(
            json={"models": [{"name": "qwen3.8:27b", "size": 17_000_000_000}]}
        )
        with TestClient(create_app(settings)) as client:
            yield client, router


def test_three_valid_options_first_time(api):
    client, router = api
    chat = router.post(f"{OLLAMA}/api/chat").mock(
        return_value=reply({"options": [COMPACT, SUNNY, ROOMY]})
    )
    res = client.post("/plans/options", json={"prompt": "a two-bedroom house"})
    assert res.status_code == 200
    body = res.json()
    assert body["attempts"] == 1 and len(body["options"]) == OPTION_COUNT
    names = [o["plan"]["name"] for o in body["options"]]
    assert names == ["Compact house", "Sun house", "Roomy house"]
    assert body["options"][2]["idea"] == "Room to grow, with a study"
    assert any(r["type"] == "office" for r in body["options"][2]["plan"]["rooms"])
    sent = json.loads(chat.calls[0].request.content)
    assert sent["format"]["title"] == "OptionsBrief"
    assert "THREE genuinely different options" in sent["messages"][1]["content"]


def test_an_idea_with_numbers_is_dropped_not_shown(api):
    client, router = api
    numeric = {**SUNNY, "idea": "A 120 m2 house for $300k"}
    router.post(f"{OLLAMA}/api/chat").mock(
        return_value=reply({"options": [COMPACT, numeric, ROOMY]})
    )
    body = client.post("/plans/options", json={"prompt": "a house"}).json()
    assert body["options"][1]["idea"] is None
    assert body["options"][1]["plan"]["name"] == "Sun house"


def test_a_broken_option_is_sent_back_and_the_good_ones_kept(api):
    client, router = api
    chat = router.post(f"{OLLAMA}/api/chat")
    chat.side_effect = [
        reply({"options": [COMPACT, SUNNY, CRAMPED]}),
        reply({"options": [ROOMY]}),
    ]
    body = client.post("/plans/options", json={"prompt": "a house"}).json()
    assert body["attempts"] == 2
    assert [o["plan"]["name"] for o in body["options"]] == [
        "Compact house",
        "Sun house",
        "Roomy house",
    ]
    feedback = json.loads(chat.calls[1].request.content)["messages"][-1]["content"]
    assert "Option 3:" in feedback and "too narrow" in feedback
    assert "Return 1 corrected option(s)" in feedback


def test_asked_rooms_are_enforced_on_every_option(api):
    client, router = api
    chat = router.post(f"{OLLAMA}/api/chat").mock(
        return_value=reply({"options": [COMPACT, SUNNY, ROOMY]})
    )
    res = client.post("/plans/options", json={"prompt": "a 3-bedroom house"})
    # Every draft has two bedrooms; after three rounds there's nothing valid to show.
    assert res.status_code == 422
    assert "bedroom" in json.dumps(res.json()["detail"]["errors"]).lower()
    assert len(chat.calls) == 3


def test_fewer_than_three_valid_still_returns_what_came_through(api):
    client, router = api
    router.post(f"{OLLAMA}/api/chat").mock(
        return_value=reply({"options": [COMPACT, CRAMPED, CRAMPED]})
    )
    body = client.post("/plans/options", json={"prompt": "a house"}).json()
    # The same compact option comes back every round: kept once, repeats sent back.
    assert [o["plan"]["name"] for o in body["options"]] == ["Compact house"]
    assert body["notes"][-1] == "Only 1 of 3 options came out valid."


def test_ollama_down_is_503(api):
    client, router = api
    router.post(f"{OLLAMA}/api/chat").mock(side_effect=httpx.ConnectError("refused"))
    res = client.post("/plans/options", json={"prompt": "a house"})
    assert res.status_code == 503


def test_options_say_what_isnt_drawn_and_refuse_a_castle(api):
    client, router = api
    chat = router.post(f"{OLLAMA}/api/chat")
    chat.side_effect = [reply({"options": [COMPACT, SUNNY, ROOMY]})]
    body = client.post(
        "/plans/options", json={"prompt": "a 2-bedroom house with a covered porch"}
    ).json()
    assert body["notices"] == [
        "Not drawn (plans here are single-storey rooms only): porch, deck or patio."
    ]
    res = client.post("/plans/options", json={"prompt": "a 100-bedroom castle"})
    assert res.status_code == 422 and chat.call_count == 1
