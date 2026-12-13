"""The AI site editor with Ollama mocked: actions checked against the layout it was shown."""

import json

import httpx
import pytest
import respx
from fastapi.testclient import TestClient

from app.main import create_app
from app.site_ai import EditContext, describe

OLLAMA = "http://127.0.0.1:11434"

CONTEXT = {
    "blocks": [
        {"id": "h1", "type": "house", "name": "Farmhouse", "x": 0, "z": 0, "w": 12, "d": 9},
        {"id": "w1", "type": "well", "x": 40, "z": -20, "w": 1, "d": 1},
    ],
    "edits": [
        {"id": "e1", "type": "dig", "label": "Pond", "x": -40, "z": 30, "w": 18, "d": 13},
    ],
    "parcel": [[-100, -80], [100, -80], [100, 80], [-100, 80]],
    "terrain": [{"x": 0, "z": 0, "height": 0, "slope_pct": 3.5}],
    "terrain_source": "USGS 3DEP",
}


def reply(obj: dict) -> httpx.Response:
    content = json.dumps(obj)
    return httpx.Response(200, json={"message": {"role": "assistant", "content": content}})


@pytest.fixture
def api(settings):
    with respx.mock(assert_all_called=False) as router:
        router.get(f"{OLLAMA}/api/tags").respond(
            json={"models": [{"name": "qwen3.8:27b", "size": 17_000_000_000}]}
        )
        with TestClient(create_app(settings)) as client:
            yield client, router


GOOD = {
    "actions": [
        {
            "op": "place_block",
            "ref": "shop",
            "type": "workshop",
            "where": {"near": {"of": "h1", "dir": "east", "gap": 15}},
            "design": "a workshop with a half bath",
        },
        {"op": "level_pad", "under": "shop", "margin": 3},
        {
            "op": "plant_trees",
            "kind": "conifer",
            "where": {"near": {"of": "h1", "dir": "north", "gap": 10}},
            "shape": {"w": 40, "d": 4},
        },
        {"op": "remove_edit", "id": "e1"},
    ],
    "summary": "Added a workshop east of the house on a level pad and a windbreak to the north.",
}


def test_actions_come_back_checked(api):
    client, router = api
    chat = router.post(f"{OLLAMA}/api/chat").mock(side_effect=[reply(GOOD)])
    res = client.post(
        "/site-edit", json={"prompt": "add a workshop and a windbreak", "context": CONTEXT}
    )
    assert res.status_code == 200
    body = res.json()
    assert [a["op"] for a in body["actions"]] == [
        "place_block",
        "level_pad",
        "plant_trees",
        "remove_edit",
    ]
    assert body["actions"][1] == {"op": "level_pad", "under": "shop", "margin": 3}
    assert body["summary"].startswith("Added a workshop")
    sent = json.loads(chat.calls[0].request.content)
    assert sent["format"]["title"] == "EditReply"
    task = sent["messages"][1]["content"]
    assert 'id h1: house "Farmhouse" at (0,0), 12 x 9 m' in task
    assert "id e1: Pond (dig) at (-40,30)" in task
    assert "add a workshop and a windbreak" in task


def test_unknown_ids_go_back_to_the_model(api):
    client, router = api
    bad = {
        "actions": [
            {"op": "move_block", "id": "h9", "where": {"x": 5, "z": 5}},
            {"op": "dig", "kind": "pond", "where": {"near": {"of": "nope", "dir": "south",
             "gap": 5}}, "shape": {"w": 10, "d": 10}, "depth": 2},
            {"op": "level_pad"},
            {"op": "plant_trees", "kind": "fruit", "where": {"x": 5}, "shape": {"w": 10, "d": 10}},
        ],
        "summary": "Moved things.",
    }  # fmt: skip
    chat = router.post(f"{OLLAMA}/api/chat").mock(side_effect=[reply(bad), reply(GOOD)])
    body = client.post("/site-edit", json={"prompt": "tidy up", "context": CONTEXT}).json()
    assert body["attempts"] == 2
    feedback = json.loads(chat.calls[1].request.content)["messages"][-1]["content"]
    assert "no block with id 'h9'" in feedback
    assert "near.of 'nope' isn't in the layout" in feedback
    assert "level_pad needs `under`, or `where` and `shape`" in feedback
    assert "needs both x and z" in feedback


def test_a_design_on_a_block_without_rooms_is_dropped_not_refused(api):
    client, router = api
    tree = {
        "actions": [
            {"op": "place_block", "type": "tree", "where": {"x": 5, "z": 5}, "design": "an oak"}
        ],
        "summary": "Planted a tree.",
    }
    router.post(f"{OLLAMA}/api/chat").mock(side_effect=[reply(tree)])
    body = client.post("/site-edit", json={"prompt": "a tree", "context": CONTEXT}).json()
    assert body["attempts"] == 1 and "design" not in body["actions"][0]
    assert body["notes"] == ["Ignored a design for a tree (only buildings with rooms have one)."]


def test_a_summary_with_numbers_is_dropped_and_bad_json_retried(api):
    client, router = api
    numbered = {**GOOD, "summary": "Dug a pond holding 400 m3."}
    router.post(f"{OLLAMA}/api/chat").mock(
        side_effect=[
            httpx.Response(200, json={"message": {"content": "not json"}}),
            reply(numbered),
        ]
    )
    body = client.post("/site-edit", json={"prompt": "pond", "context": CONTEXT}).json()
    assert body["attempts"] == 2 and body["summary"] is None


def test_gives_up_with_the_errors_and_503_without_ollama(api):
    client, router = api
    router.post(f"{OLLAMA}/api/chat").respond(
        json={"message": {"content": json.dumps({"actions": [{"op": "remove_block", "id": "x"}]})}}
    )
    res = client.post("/site-edit", json={"prompt": "remove it", "context": CONTEXT})
    assert res.status_code == 422
    assert res.json()["detail"]["errors"] == ["Action 1: there's no block with id 'x'"]
    router.get(f"{OLLAMA}/api/tags").mock(side_effect=httpx.ConnectError("refused"))
    assert client.post("/site-edit", json={"prompt": "remove it"}).status_code == 503


def test_describe_says_when_the_parcel_is_unknown():
    text = describe(EditContext())
    assert "Parcel boundary: unknown." in text and "Blocks: none yet." in text


def test_existing_buildings_adopted_then_changed(api):
    client, router = api
    ctx = {
        **CONTEXT,
        "structures": [
            {"id": "52550794", "use": "Single Family Dwelling", "x": 60, "z": 10, "area_m2": 144}
        ],
    }
    good = {
        "actions": [
            {"op": "adopt_existing", "ref": "old", "structure_id": "52550794", "storeys": 1},
            {"op": "change_existing", "id": "old", "add_storeys": 1},
        ],
        "summary": "Added a second storey to the existing house.",
    }
    bad = {"actions": [{"op": "change_existing", "id": "h1", "add_storeys": 1}]}
    chat = router.post(f"{OLLAMA}/api/chat").mock(side_effect=[reply(bad), reply(good)])
    body = client.post("/site-edit", json={"prompt": "add a floor", "context": ctx}).json()
    assert body["attempts"] == 2
    assert body["actions"][1] == {"op": "change_existing", "id": "old", "add_storeys": 1}
    task = json.loads(chat.calls[0].request.content)["messages"][1]["content"]
    assert "structure 52550794: Single Family Dwelling at (60,10), 144 m2, height unknown" in task
    feedback = json.loads(chat.calls[1].request.content)["messages"][-1]["content"]
    assert "'h1' isn't an existing building in the layout" in feedback


def test_small_model_slips_are_mended(api):
    client, router = api
    sloppy = {
        "actions": [
            {"op": "place_block", "type": "cabin", "where": {"near": {"of": "site_point",
             "dir": "east", "gap": 25}}},
            {"op": "level_pad", "under": "cabin"},
            {"op": "dig", "kind": "pond", "where": {"near": {"of": "cabin", "dir": "south",
             "gap": 30}}, "shape": {"w": 18, "d": 12}, "depth": 1.5},
        ],
        "summary": "Added a cabin and a pond.",
    }  # fmt: skip
    router.post(f"{OLLAMA}/api/chat").mock(side_effect=[reply(sloppy)])
    body = client.post("/site-edit", json={"prompt": "cabin and pond", "context": CONTEXT}).json()
    assert body["attempts"] == 1
    first = body["actions"][0]
    assert first["ref"] == "cabin" and first["where"]["near"]["of"] == "site"


def test_drives_surfaces_and_fences(api):
    client, router = api
    good = {
        "actions": [
            {"op": "grade_drive", "to": "h1", "from": {"x": -100, "z": 70}, "surface": "paved"},
            {"op": "grade_drive", "to": "h1"},
            {"op": "lay_surface", "material": "paving",
             "where": {"near": {"of": "h1", "dir": "south", "gap": 0}}, "shape": {"w": 8, "d": 5}},
            {"op": "build_fence", "kind": "rail", "around": "h1", "margin": 5},
            {"op": "build_fence", "kind": "deer", "around": "parcel"},
        ],
        "summary": "A paved drive, a patio and fences.",
    }  # fmt: skip
    router.post(f"{OLLAMA}/api/chat").mock(side_effect=[reply(good)])
    body = client.post("/site-edit", json={"prompt": "drive, patio, fences", "context": CONTEXT})
    assert body.status_code == 200, body.text
    actions = body.json()["actions"]
    # "from" goes back out under its own name; a drive without one starts at the road.
    assert actions[0]["from"] == {"x": -100.0, "z": 70.0}
    assert "from" not in actions[1] and actions[1]["to"] == "h1"
    assert actions[4]["around"] == "parcel"

    bad = {
        "actions": [
            {"op": "grade_drive", "to": "barn9"},
            {"op": "build_fence", "kind": "wire"},
            {"op": "build_fence", "kind": "wire", "around": "nothing"},
        ],
    }
    router.post(f"{OLLAMA}/api/chat").mock(side_effect=[reply(bad)] * 3)
    res = client.post("/site-edit", json={"prompt": "fence it", "context": CONTEXT})
    assert res.status_code == 422
    errors = "\n".join(res.json()["detail"]["errors"])
    assert "grade_drive to 'barn9'" in errors
    assert "needs `around`, or `along`" in errors
    assert "build_fence around 'nothing'" in errors


def test_notes_and_a_shared_road_go_through_checked(api):
    client, router = api
    first = {
        "actions": [
            {"op": "pin_note", "text": "Big oak, keep", "where": {"x": 5, "z": 5}},
            {"op": "grade_drive", "to": "h1", "shared": True},
            {"op": "pin_note", "text": "Wet here", "where": {"near": {"of": "nope", "dir": "east",
             "gap": 1}}},
        ],
        "summary": "Noted the oak and laid a shared road.",
    }  # fmt: skip
    good = {**first, "actions": first["actions"][:2]}
    chat = router.post(f"{OLLAMA}/api/chat").mock(side_effect=[reply(first), reply(good)])
    body = client.post("/site-edit", json={"prompt": "note the oak", "context": CONTEXT}).json()
    assert body["attempts"] == 2
    feedback = json.loads(chat.calls[1].request.content)["messages"][-1]["content"]
    assert "near.of 'nope' isn't in the layout" in feedback
    assert body["actions"][0] == {
        "op": "pin_note",
        "text": "Big oak, keep",
        "where": {"x": 5, "z": 5},
    }
    assert body["actions"][1]["shared"] is True


def test_moving_a_block_near_itself_is_a_shift_from_where_it_stands(api):
    client, router = api
    moves = {
        "actions": [
            {"op": "move_block", "id": "h1", "where": {"near": {"of": "h1", "dir": "north",
             "gap": 20}}},
        ],
        "summary": "Moved the house north.",
    }  # fmt: skip
    router.post(f"{OLLAMA}/api/chat").mock(side_effect=[reply(moves)])
    body = client.post(
        "/site-edit", json={"prompt": "move the house 20 m north", "context": CONTEXT}
    ).json()
    move = body["actions"][0]
    assert move["by"] == {"dir": "north", "m": 20} and move.get("where") is None


def test_buildings_beyond_a_homestead_are_refused_before_the_model(api):
    client, router = api
    chat = router.post(f"{OLLAMA}/api/chat")
    body = client.post(
        "/site-edit", json={"prompt": "Build a 30-storey apartment tower", "context": CONTEXT}
    ).json()
    assert body["actions"] == [] and "beyond what Havenland plans" in body["notes"][0]
    assert chat.call_count == 0
