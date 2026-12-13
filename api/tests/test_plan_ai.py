"""AI plan generation with Ollama mocked: valid first time, fixed after feedback, or rejected.

New designs come back from the model as a room brief (laid out by plan_layout). Revisions of a
plan whose rooms are still in rows go through its brief too; other plans come back in full.
"""

import copy
import json

import httpx
import pytest
import respx
from fastapi.testclient import TestClient

from app.main import create_app
from app.plan_ai import EXAMPLE_BRIEF, asked_counts, not_drawn, tidy
from app.plan_layout import PlanBrief, layout_brief
from app.plans import BuildingPlan, validate_plan
from tests.conftest import fixture_json

OLLAMA = "http://127.0.0.1:11434"
TEMPLATES = fixture_json("plan_templates.json")


def reply(plan: dict) -> dict:
    return {"message": {"role": "assistant", "content": json.dumps(plan)}, "done": True}


@pytest.fixture
def api(settings):
    with respx.mock(assert_all_called=False) as router:
        router.get(f"{OLLAMA}/api/tags").respond(
            json={"models": [{"name": "qwen3.8:27b", "size": 17_000_000_000}]}
        )
        with TestClient(create_app(settings)) as client:
            yield client, router


def test_new_design_from_a_brief_first_time(api):
    client, router = api
    chat = router.post(f"{OLLAMA}/api/chat").respond(json=reply(EXAMPLE_BRIEF))
    res = client.post("/plans/generate", json={"prompt": "a two-bedroom stucco house"})
    assert res.status_code == 200
    body = res.json()
    assert body["attempts"] == 1 and body["plan"]["name"] == "Two-bedroom house"
    assert len(body["plan"]["rooms"]) == 6 and body["plan"]["openings"]
    sent = json.loads(chat.calls[0].request.content)
    assert sent["format"]["title"] == "PlanBrief"  # structured output constrained to the brief
    assert "a two-bedroom stucco house" in sent["messages"][1]["content"]


def test_cramped_brief_gets_the_errors_and_a_second_try(api):
    client, router = api
    broken = copy.deepcopy(EXAMPLE_BRIEF)
    broken["rows"][1]["depth"] = 0.5  # a 0.5 m hall row
    chat = router.post(f"{OLLAMA}/api/chat")
    chat.side_effect = [
        httpx.Response(200, json=reply(broken)),
        httpx.Response(200, json=reply(EXAMPLE_BRIEF)),
    ]
    body = client.post("/plans/generate", json={"prompt": "small house"}).json()
    assert body["attempts"] == 2
    feedback = json.loads(chat.calls[1].request.content)["messages"][-1]["content"]
    assert "Hall is too narrow" in feedback and "fewer rooms in that row" in feedback
    assert feedback.endswith("corrected brief.")


def test_asked_counts():
    assert asked_counts("3-bedroom home with two bathrooms") == {"bedroom": 3, "bath": 2}
    assert asked_counts("cabin, 70 m², 2 bed, one bath") == {"bedroom": 2, "bath": 1}
    assert asked_counts("commons hall for 30 people with two washrooms") == {"bath": 2}
    assert asked_counts("studio cabin with a bathroom") == {}


def test_brief_missing_asked_rooms_is_sent_back(api):
    client, router = api
    four = copy.deepcopy(EXAMPLE_BRIEF)
    four["width"] = 14
    four["rows"][0]["rooms"] += copy.deepcopy(four["rows"][0]["rooms"])
    chat = router.post(f"{OLLAMA}/api/chat")
    chat.side_effect = [
        httpx.Response(200, json=reply(EXAMPLE_BRIEF)),  # 2 bedrooms, 1 bath
        httpx.Response(200, json=reply(four)),  # 4 bedrooms, 2 baths
    ]
    body = client.post(
        "/plans/generate", json={"prompt": "4-bedroom house with two bathrooms"}
    ).json()
    assert body["attempts"] == 2
    assert sum(r["type"] == "bedroom" for r in body["plan"]["rooms"]) == 4
    feedback = json.loads(chat.calls[1].request.content)["messages"][-1]["content"]
    assert "asks for 4 bedrooms but the brief has 2" in feedback
    assert "asks for 2 bathrooms but the brief has 1" in feedback


def test_brief_that_breaks_the_schema_is_retried(api):
    client, router = api
    chat = router.post(f"{OLLAMA}/api/chat")
    chat.side_effect = [
        httpx.Response(200, json=reply({"name": "x", "rows": []})),
        httpx.Response(200, json=reply(EXAMPLE_BRIEF)),
    ]
    body = client.post("/plans/generate", json={"prompt": "house"}).json()
    assert body["attempts"] == 2
    feedback = json.loads(chat.calls[1].request.content)["messages"][-1]["content"]
    assert "rows" in feedback and "width" in feedback


def test_revising_sends_the_current_plan(api):
    client, router = api
    chat = router.post(f"{OLLAMA}/api/chat").respond(json=reply(TEMPLATES["cabin"]))
    client.post(
        "/plans/generate", json={"prompt": "make the bedroom bigger", "current": TEMPLATES["cabin"]}
    )
    sent = json.loads(chat.calls[0].request.content)
    task = sent["messages"][1]["content"]
    assert task.startswith("Here is the current plan") and "make the bedroom bigger" in task
    assert sent["format"]["title"] == "BuildingPlan"


def test_broken_revision_gets_the_errors(api):
    client, router = api
    broken = copy.deepcopy(TEMPLATES["cabin"])
    broken["rooms"][2]["d"] = 1.0  # bath too narrow and a gap below it
    chat = router.post(f"{OLLAMA}/api/chat")
    chat.side_effect = [
        httpx.Response(200, json=reply(broken)),
        httpx.Response(200, json=reply(TEMPLATES["cabin"])),
    ]
    body = client.post(
        "/plans/generate", json={"prompt": "smaller bath", "current": TEMPLATES["cabin"]}
    ).json()
    assert body["attempts"] == 2
    feedback = json.loads(chat.calls[1].request.content)["messages"][-1]["content"]
    assert "Bath is too narrow" in feedback and "must fill it" in feedback


def test_revising_a_drafted_plan_goes_through_its_brief(api):
    # The 2026-10-26 GPU sweep: asked to "add a mudroom" on a drafted plan, the model moved
    # rooms in the full plan and left them without doors three times. A plan still in rows is
    # now revised as a brief, so the app draws the doors.
    client, router = api
    current = layout_brief(PlanBrief.model_validate(EXAMPLE_BRIEF))
    bigger = copy.deepcopy(EXAMPLE_BRIEF)
    bigger["rows"][0]["rooms"].append({"name": "Mudroom", "type": "utility", "width": 2.5})
    bigger["width"] = 12.5
    chat = router.post(f"{OLLAMA}/api/chat").respond(json=reply(bigger))
    res = client.post("/plans/generate", json={"prompt": "add a mudroom", "current": current})
    assert res.status_code == 200
    body = res.json()
    assert any(r["name"] == "Mudroom" for r in body["plan"]["rooms"])
    assert body["notices"] == []  # its doors were the drawn ones: nothing hand-placed was lost
    sent = json.loads(chat.calls[0].request.content)
    assert sent["format"]["title"] == "PlanBrief"
    task = sent["messages"][1]["content"]
    assert task.startswith("Here is the current room brief") and "add a mudroom" in task
    brief = json.loads(task.split("\n")[1])
    assert [r["name"] for r in brief["rows"][0]["rooms"]] == [
        r["name"] for r in EXAMPLE_BRIEF["rows"][0]["rooms"]
    ]


def test_revising_through_the_brief_says_hand_placed_doors_were_redrawn(api):
    client, router = api
    current = layout_brief(PlanBrief.model_validate(EXAMPLE_BRIEF))
    door = next(o for o in current["openings"] if o["type"] == "door")
    door["hinge"] = "end"  # flipped by hand in the designer
    router.post(f"{OLLAMA}/api/chat").respond(json=reply(EXAMPLE_BRIEF))
    body = client.post("/plans/generate", json={"prompt": "rename it", "current": current}).json()
    assert body["notices"] == ["Doors and windows were redrawn for the revised rooms."]


def test_too_many_rooms_is_answered_without_asking_the_model(api):
    client, router = api
    chat = router.post(f"{OLLAMA}/api/chat").respond(json=reply(EXAMPLE_BRIEF))
    res = client.post("/plans/generate", json={"prompt": "a 100-bedroom castle with a moat"})
    assert res.status_code == 422
    detail = res.json()["detail"]
    assert detail["message"] == "That's more rooms than one plan here holds"
    assert detail["errors"] == [
        "100 bedrooms is more than a plan here holds: Havenland drafts single-storey "
        "buildings with up to 8"
    ]
    assert not chat.called
    assert asked_counts("a 12-bedroom lodge, 10 bathrooms") == {"bedroom": 12, "bath": 10}


def test_what_isnt_drawn_is_said(api):
    client, router = api
    with_garage = copy.deepcopy(EXAMPLE_BRIEF)
    with_garage["rows"][0]["rooms"].append({"name": "Garage", "type": "garage", "width": 6.5})
    with_garage["width"] += 6.5
    chat = router.post(f"{OLLAMA}/api/chat")
    chat.side_effect = [
        httpx.Response(200, json=reply(EXAMPLE_BRIEF)),  # no garage: sent back
        httpx.Response(200, json=reply(with_garage)),
    ]
    body = client.post(
        "/plans/generate", json={"prompt": "a 2-bedroom house with an attached two-car garage"}
    ).json()
    assert body["notices"] == [] and body["attempts"] == 2
    feedback = json.loads(chat.calls[1].request.content)["messages"][-1]["content"]
    assert "asks for 1 garage but the brief has 0" in feedback
    assert not_drawn("a cabin with a loft, a porch and a basement") == [
        "Not drawn (plans here are single-storey rooms only): porch, deck or patio; "
        "upper floor or loft; basement or cellar."
    ]
    assert not_drawn("a kitchen with a deckled sink and a carpeted hall") == []


def test_gives_up_with_the_errors(api):
    client, router = api
    broken = copy.deepcopy(EXAMPLE_BRIEF)
    broken["rows"][0]["rooms"] *= 3  # nine rooms in 10 m: all too narrow
    router.post(f"{OLLAMA}/api/chat").respond(json=reply(broken))
    res = client.post("/plans/generate", json={"prompt": "cabin"})
    assert res.status_code == 422
    assert any("too narrow" in e for e in res.json()["detail"]["errors"])


def test_ollama_down_is_503(api):
    client, router = api
    router.get(f"{OLLAMA}/api/tags").mock(side_effect=httpx.ConnectError("refused"))
    assert client.post("/plans/generate", json={"prompt": "cabin"}).status_code == 503


def test_tidy_snaps_and_pulls_openings_inside():
    raw = copy.deepcopy(TEMPLATES["cabin"])
    raw["rooms"][0]["w"] = 5.013
    raw["openings"][0]["offset"] = 9.0  # way past the end of its wall
    out = tidy(raw)
    assert out["rooms"][0]["w"] == 5.0
    o = out["openings"][0]
    assert o["offset"] + o["width"] <= 5.0 - 0.1 + 1e-9


def test_tidy_puts_doors_on_us_stock_sizes():
    raw = copy.deepcopy(TEMPLATES["cabin"])
    # A model's metric habits: 0.9 x 2.1 doors, a 1.8 m glass door; windows stay on the grid.
    for o in raw["openings"]:
        if o["type"] == "door":
            o["width"], o["height"] = 0.9, 2.1
        elif o["type"] == "glass_door":
            o["width"], o["height"] = 1.8, 2.05
    out = tidy(raw)
    doors = [o for o in out["openings"] if o["type"] == "door"]
    glass = [o for o in out["openings"] if o["type"] == "glass_door"]
    assert {(o["width"], o["height"]) for o in doors} == {(0.914, 2.1)}  # 2.1 isn't within 3 cm
    assert {(o["width"], o["height"]) for o in glass} == {(1.829, 2.032)}
    assert validate_plan(BuildingPlan.model_validate(out)) == []


def test_a_stock_width_that_would_overrun_its_wall_stays_on_the_grid():
    raw = copy.deepcopy(TEMPLATES["cabin"])
    room = raw["rooms"][0]
    door = {"id": "x", "type": "door", "room": room["id"], "side": "n", "offset": 0.1,
            "width": 0.9, "height": 2.032, "sill": 0}  # fmt: skip
    room["w"] = 1.1  # room for 0.9 m (cap 0.9), not for 0.914
    raw["openings"] = [door]
    o = tidy(raw)["openings"][0]
    assert o["width"] == 0.9 and o["offset"] + o["width"] <= 1.1 - 0.1 + 1e-9


def test_cpu_only_and_small_context_options(settings):
    import dataclasses

    from app.main import create_app as make

    cpu = dataclasses.replace(settings, ollama_num_gpu=0, ollama_model="qwen3:4b")
    with respx.mock(assert_all_called=False) as router:
        chat = router.post(f"{OLLAMA}/api/chat").respond(json=reply(EXAMPLE_BRIEF))
        with TestClient(make(cpu)) as client:
            assert client.post("/plans/generate", json={"prompt": "cabin"}).status_code == 200
    options = json.loads(chat.calls[0].request.content)["options"]
    assert options["num_gpu"] == 0 and options["num_ctx"] == 8192


def test_ollama_timeout_says_so(api):
    client, router = api
    router.post(f"{OLLAMA}/api/chat").mock(side_effect=httpx.ReadTimeout(""))
    res = client.post("/plans/generate", json={"prompt": "cabin"})
    assert res.status_code == 503 and res.json()["detail"].endswith("ReadTimeout")


def test_a_draft_far_from_the_size_asked_goes_back_then_says_so(api):
    client, router = api
    # The example brief is 85 m² (915 sq ft); 1600 sq ft is asked every time.
    chat = router.post(f"{OLLAMA}/api/chat").respond(json=reply(EXAMPLE_BRIEF))
    body = client.post("/plans/generate", json={"prompt": "a 2 bedroom house, 1600 sq ft"}).json()
    assert body["attempts"] == 3
    feedback = json.loads(chat.calls[1].request.content)["messages"][-1]["content"]
    assert "about 149 m² (1600 sq ft) of floor; this draft has 85 m² (915 sq ft)" in feedback
    assert "You asked for about 1,600 sq ft; this draft is 915 sq ft." in body["notices"]
    # Within 15%, or under a ceiling, it's taken the first time.
    near = client.post("/plans/generate", json={"prompt": "a 2 bedroom house, 950 sq ft"}).json()
    assert near["attempts"] == 1 and not any("sq ft" in n for n in near["notices"])
    under = client.post("/plans/generate", json={"prompt": "a cabin under 1000 sq ft"}).json()
    assert under["attempts"] == 1


def test_a_bedroom_under_the_code_minimum_is_sent_back():
    from app.plan_ai import small_rooms

    plan = BuildingPlan.model_validate(layout_brief(PlanBrief.model_validate(EXAMPLE_BRIEF)))
    assert small_rooms(plan) == []
    tiny = plan.model_copy(
        update={
            "rooms": [
                r.model_copy(update={"w": 1.35, "d": 3.35}) if r.type == "bedroom" else r
                for r in plan.rooms
            ]
        }
    )
    assert small_rooms(tiny) and "IRC R304" in small_rooms(tiny)[0]
