"""Plans of more than one storey: the same rules as web/src/building/plan.ts validatePlan."""

import copy
import json

import pytest
import respx
from fastapi.testclient import TestClient
from pydantic import ValidationError

from app.main import create_app
from app.plans import BuildingPlan, single_storey_schema, validate_plan
from tests.conftest import fixture_json

TEMPLATES = fixture_json("plan_templates.json")
OLLAMA = "http://127.0.0.1:11434"


def ground_with_stair() -> dict:
    """The cabin with a 1.2 m stair split off the west of its living room (as splitRoom)."""
    raw = copy.deepcopy(TEMPLATES["cabin"])
    raw["rooms"][0] = {"id": "living", "name": "Stair", "type": "stair",
                       "x": 0, "y": 0, "w": 1.2, "d": 6}  # fmt: skip
    raw["rooms"].append({"id": "liv2", "name": "Living", "type": "living",
                         "x": 1.2, "y": 0, "w": 3.8, "d": 6})  # fmt: skip
    for o in raw["openings"]:
        if o["id"] in ("ln", "front"):
            o["room"], o["offset"] = "liv2", round(o["offset"] - 1.2, 3)
        elif o["id"] in ("d-bed", "d-bath"):
            o["room"] = "liv2"
    raw["openings"].append({"id": "d-st", "type": "door", "room": "living", "side": "e",
                            "offset": 2.6, "width": 0.813, "height": 2.032, "sill": 0})  # fmt: skip
    return raw


def two_storey() -> dict:
    """The ground floor plus a floor over it, as addFloor makes it."""
    raw = ground_with_stair()
    types = {"living": "stair", "bath": "bath"}
    rooms = [
        {**r, "id": f"f2{r['id']}", "type": types.get(r["id"], "bedroom"), "name": r["id"]}
        for r in raw["rooms"]
    ]
    openings = []
    for o in raw["openings"]:
        up = {**o, "id": f"f2{o['id']}", "room": f"f2{o['room']}"}
        if o["id"] == "front":  # an outside door below is a window above
            up.update(type="window", height=1.3, sill=0.9)
        openings.append(up)
    raw["floors"] = [{"rooms": rooms, "openings": openings}]
    return raw


def test_a_floor_over_a_stair_is_valid():
    assert validate_plan(BuildingPlan.model_validate(ground_with_stair())) == []
    assert validate_plan(BuildingPlan.model_validate(two_storey())) == []


def test_a_single_storey_plan_round_trips_without_floors():
    plan = BuildingPlan.model_validate(TEMPLATES["cabin"])
    assert plan.floors == []
    assert validate_plan(plan) == []


def test_upper_floor_stair_must_be_over_the_stair_below():
    raw = two_storey()
    up = raw["floors"][0]["rooms"]
    up[0]["type"], up[1]["type"] = "bedroom", "stair"  # the stair moved over the living room
    errors = validate_plan(BuildingPlan.model_validate(raw))
    assert "Floor 2's stair room isn't over the stair below" in errors

    raw = two_storey()
    raw["rooms"][0]["type"] = "living"
    errors = validate_plan(BuildingPlan.model_validate(raw))
    assert "Ground floor needs a stair room to reach floor 2" in errors


def test_upper_rooms_are_reached_from_the_stair_not_outside():
    raw = two_storey()
    up = raw["floors"][0]
    up["openings"] = [o for o in up["openings"] if o["id"] != "f2d-bath"]
    errors = validate_plan(BuildingPlan.model_validate(raw))
    assert any(e.startswith("Floor 2: ") and "can't be reached" in e for e in errors)
    # No outside door is asked of an upper floor.
    assert not any("needs an outside door" in e for e in errors)


def test_at_most_three_storeys():
    raw = two_storey()
    raw["floors"] = raw["floors"] * 3
    with pytest.raises(ValidationError):
        BuildingPlan.model_validate(raw)


def test_the_model_is_given_a_single_storey_schema():
    schema = single_storey_schema()
    assert "floors" not in schema["properties"]
    assert "Floor" not in schema.get("$defs", {})
    assert "floors" in BuildingPlan.model_json_schema()["properties"]


@pytest.fixture
def api(settings):
    with respx.mock(assert_all_called=False) as router:
        router.get(f"{OLLAMA}/api/tags").respond(
            json={"models": [{"name": "qwen3.8:27b", "size": 17_000_000_000}]}
        )
        with TestClient(create_app(settings)) as client:
            yield client, router


def test_revising_keeps_the_upper_floors(api):
    client, router = api
    revised = ground_with_stair()
    revised["materials"]["exterior"] = "stucco"
    chat = router.post(f"{OLLAMA}/api/chat").respond(
        json={"message": {"role": "assistant", "content": json.dumps(revised)}, "done": True}
    )
    res = client.post("/plans/generate", json={"prompt": "make it stucco", "current": two_storey()})
    assert res.status_code == 200, res.text
    body = res.json()
    assert body["plan"]["materials"]["exterior"] == "stucco"
    assert len(body["plan"]["floors"]) == 1
    assert any("upper floors are as they were" in n for n in body["notices"])
    sent = json.loads(chat.calls[0].request.content)
    assert "floors" not in sent["messages"][1]["content"]
