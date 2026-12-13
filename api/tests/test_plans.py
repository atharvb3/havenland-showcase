"""Plan validation, checked against the web app's templates (shared JSON fixture)."""

import copy

import pytest

from app.plans import OUTSIDE, BuildingPlan, door_links, validate_plan
from tests.conftest import fixture_json

TEMPLATES = fixture_json("plan_templates.json")


@pytest.mark.parametrize("kind", sorted(TEMPLATES))
def test_web_templates_pass_python_validation(kind):
    assert validate_plan(BuildingPlan.model_validate(TEMPLATES[kind])) == []


def cabin() -> dict:
    return copy.deepcopy(TEMPLATES["cabin"])


def test_same_errors_as_the_web_validator():
    raw = cabin()
    raw["rooms"][1]["d"] = 3  # gap above the bath
    raw["openings"] = [o for o in raw["openings"] if o["id"] != "d-bath"]
    raw["openings"].append(
        {"id": "bad", "type": "window", "room": "bed", "side": "s", "offset": 0.5,
         "width": 1, "height": 1, "sill": 1}
    )  # fmt: skip
    errors = "\n".join(validate_plan(BuildingPlan.model_validate(raw)))
    assert "must fill it" in errors
    assert "Bath can't be reached" in errors
    assert "window on an inside wall" in errors


def test_overlaps_and_oversized_openings():
    raw = cabin()
    raw["rooms"][2]["y"] = 3.0  # bath now overlaps the bedroom
    raw["openings"][0]["width"] = 5.0  # front door wider than the living room's side
    errors = "\n".join(validate_plan(BuildingPlan.model_validate(raw)))
    assert "Bedroom overlaps Bath" in errors
    assert "glass door on Living + kitchen's s side doesn't fit" in errors


def test_unknown_materials_are_listed_with_choices():
    raw = cabin()
    raw["materials"]["roof"] = "gold_leaf"
    errors = validate_plan(BuildingPlan.model_validate(raw))
    assert any("Unknown roof material 'gold_leaf'" in e and "standing_seam" in e for e in errors)


def test_door_links():
    links = door_links(BuildingPlan.model_validate(cabin()))
    assert ("living", OUTSIDE) in links
    assert ("living", "bed") in links and ("living", "bath") in links


def test_stacked_openings_and_slivers_are_refused_like_the_designer_does():
    raw = cabin()
    window = next(o for o in raw["openings"] if o["type"] == "window")
    raw["openings"].append({**window, "id": "stacked", "offset": window["offset"] + 0.2})
    raw["openings"].append({**window, "id": "sliver", "offset": 0.1, "width": 0.1})
    errors = "\n".join(validate_plan(BuildingPlan.model_validate(raw)))
    assert "overlaps the window" in errors
    assert "under 0.3 m across" in errors


def test_a_door_both_rooms_list_is_one_door():
    for kind, plan in TEMPLATES.items():
        assert validate_plan(BuildingPlan.model_validate(plan)) == [], kind


def test_a_door_keeps_its_hinge_jamb_and_refuses_others():
    raw = cabin()
    door = next(o for o in raw["openings"] if o["type"] == "door")
    door["hinge"] = "end"
    plan = BuildingPlan.model_validate(raw)
    assert validate_plan(plan) == []
    assert next(o for o in plan.openings if o.id == door["id"]).hinge == "end"
    door["hinge"] = "middle"
    with pytest.raises(ValueError):
        BuildingPlan.model_validate(raw)


def test_garage_doors_stay_on_the_ground_floor_at_the_floor():
    garage = TEMPLATES["garage"]
    assert validate_plan(BuildingPlan.model_validate(garage)) == []
    raised = {**garage, "openings": [{**o, "sill": 0.3} if o["type"] == "garage_door" else o
                                     for o in garage["openings"]]}  # fmt: skip
    assert any(
        "must start at the floor" in e for e in validate_plan(BuildingPlan.model_validate(raised))
    )


def test_a_basement_round_trips_and_its_depth_is_bounded():
    from pydantic import ValidationError

    plan = BuildingPlan.model_validate({**cabin(), "basement": {"depth": 2.4}})
    assert plan.model_dump()["basement"] == {"depth": 2.4}
    # A plan without one leaves the field out, as it came.
    assert "basement" not in BuildingPlan.model_validate(cabin()).model_dump()
    with pytest.raises(ValidationError):
        BuildingPlan.model_validate({**cabin(), "basement": {"depth": 6}})


def test_furniture_placed_by_hand_round_trips_on_each_floor():
    from pydantic import ValidationError

    wc = {"id": "wc", "kind": "toilet-procedural", "room": "bath", "x": 6.5, "y": 4.5,
          "w": 0.42, "d": 0.7, "rot": 3.14159}  # fmt: skip
    plan = BuildingPlan.model_validate({**cabin(), "furniture": [wc]})
    assert plan.model_dump()["furniture"] == [wc]
    assert "furniture" not in BuildingPlan.model_validate(cabin()).model_dump()
    with pytest.raises(ValidationError):
        BuildingPlan.model_validate({**cabin(), "furniture": [{**wc, "w": 0}]})
    # An upper floor keeps its own.
    raw = cabin()
    raw["floors"] = [{"rooms": raw["rooms"], "openings": [], "furniture": [wc]}]
    dumped = BuildingPlan.model_validate(raw).model_dump()
    assert dumped["floors"][0]["furniture"] == [wc] and "furniture" not in dumped


def test_dormers_round_trip_on_the_roof():
    d = {"id": "d1", "kind": "shed", "side": "s", "offset": 4, "width": 2.4, "front": 2.2}
    raw = cabin()
    raw["roof"] = {**raw["roof"], "dormers": [d]}
    assert BuildingPlan.model_validate(raw).model_dump()["roof"]["dormers"] == [d]
    assert "dormers" not in BuildingPlan.model_validate(cabin()).model_dump()["roof"]
