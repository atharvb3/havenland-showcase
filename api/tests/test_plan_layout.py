"""Room briefs → exact plans: always tiled, reachable, and with openings clear of each other."""

import copy
import os
import random
import subprocess
import sys
from pathlib import Path

from app.plan_ai import EXAMPLE_BRIEF
from app.plan_layout import PlanBrief, layout_brief, plan_to_brief
from app.plans import BuildingPlan, door_links, validate_plan

ROOF = {"type": "gable", "pitch_deg": 25, "ridge": "x", "overhang": 0.5}
MATERIALS = {
    "exterior": "stucco",
    "roof": "standing_seam",
    "floor": "oak_floor",
    "trim": "black_planks",
}


def plan_of(brief: dict) -> BuildingPlan:
    return BuildingPlan.model_validate(layout_brief(PlanBrief.model_validate(brief)))


def overlapping_openings(plan: BuildingPlan) -> list[tuple[str, str]]:
    clashes = []
    for i, a in enumerate(plan.openings):
        for b in plan.openings[i + 1 :]:
            if (a.room, a.side) == (b.room, b.side):
                if a.offset < b.offset + b.width and b.offset < a.offset + a.width:
                    clashes.append((a.id, b.id))
    return clashes


def test_example_brief_lays_out_a_valid_plan():
    plan = plan_of(EXAMPLE_BRIEF)
    assert validate_plan(plan) == []
    assert (plan.width, plan.depth) == (10, 8.5)
    assert [r.id for r in plan.rooms] == [
        "bedroom",
        "bath",
        "bedroom2",
        "hall",
        "kitchen",
        "living",
    ]
    # Rows split the depth in proportion (3.4 : 1.3 : 3.8 of 8.5 m), snapped to 5 cm.
    assert {r.y for r in plan.rooms} == {0, 3.4, 4.7}


def test_front_door_is_on_the_south_of_the_living_room():
    plan = plan_of(EXAMPLE_BRIEF)
    front = plan.openings[0]
    # Side-hinged, so the designer's egress check (IRC R311.2) passes on every AI draft.
    assert (front.type, front.room, front.side) == ("door", "living", "s")


def test_bedrooms_open_off_the_hall_not_the_bath():
    links = door_links(plan_of(EXAMPLE_BRIEF))
    for bed in ("bedroom", "bedroom2"):
        assert (bed, "hall") in links
        assert (bed, "bath") not in links and ("bath", bed) not in links


def test_large_south_windows_and_small_bath_window():
    plan = plan_of(EXAMPLE_BRIEF)
    south = [o for o in plan.openings if o.type == "window" and o.side == "s"]
    assert south and max(o.width for o in south) >= 2.5
    bath = [o for o in plan.openings if o.room == "bath" and o.type == "window"]
    assert len(bath) == 1 and bath[0].sill == 1.5
    assert not [o for o in plan.openings if o.room == "hall" and o.type == "window"]


def test_room_types_without_a_public_room_still_get_in():
    brief = copy.deepcopy(EXAMPLE_BRIEF)
    brief["rows"] = [
        {"depth": 3, "rooms": [{"name": "Bunk room", "type": "bedroom", "width": 4}]},
        {"depth": 3, "rooms": [{"name": "Store", "type": "storage", "width": 4}]},
    ]
    brief["width"] = 4
    plan = plan_of(brief)
    assert validate_plan(plan) == []


def test_random_briefs_always_validate():
    """Any brief whose rooms come out at least 1.2 m each way lays out a valid plan."""
    rng = random.Random(7)
    types = ["living", "kitchen", "bedroom", "bath", "hall", "storage", "office", "workshop"]
    for _ in range(300):
        width = round(rng.uniform(4, 20), 2)
        depth = round(rng.uniform(4, 16), 2)
        n_rows = rng.randint(1, max(1, min(4, int(depth // 1.6))))
        rows = []
        for _ in range(n_rows):
            n_rooms = rng.randint(1, max(1, min(5, int(width // 1.6))))
            rows.append(
                {
                    "depth": rng.uniform(1, 2),
                    "rooms": [
                        {"name": f"R{i}", "type": rng.choice(types), "width": rng.uniform(1, 2)}
                        for i in range(n_rooms)
                    ],
                }
            )
        brief = {
            "name": "Random",
            "width": width,
            "depth": depth,
            "wall_height": rng.uniform(2.4, 4),
            "rows": rows,
            "large_south_windows": rng.random() < 0.5,
            "roof": ROOF,
            "materials": MATERIALS,
        }
        plan = plan_of(brief)
        if any(r.w < 1.2 or r.d < 1.2 for r in plan.rooms):
            continue  # the validator reports these to the model
        assert validate_plan(plan) == [], brief
        assert overlapping_openings(plan) == [], brief


def test_a_drafted_plan_reads_back_as_its_brief():
    for sunny in (False, True):
        brief = {**copy.deepcopy(EXAMPLE_BRIEF), "large_south_windows": sunny}
        plan = plan_of(brief)
        found = plan_to_brief(plan)
        assert found is not None
        back, same = found
        assert same and back.large_south_windows == sunny
        assert BuildingPlan.model_validate(layout_brief(back)) == plan


def test_hand_placed_openings_and_moved_rooms():
    plan = plan_of(EXAMPLE_BRIEF)
    moved = plan.model_copy(deep=True)
    moved.openings[0].offset += 0.3  # a door slid along its wall
    assert plan_to_brief(moved)[1] is False
    # Rooms in columns (a room spanning two rows) don't form rows: no brief.
    cols = plan.model_copy(deep=True)
    cols.rooms[0].d += cols.rooms[-1].d
    assert plan_to_brief(cols) is None


def test_the_same_brief_gets_the_same_doors_in_every_process():
    # Doors once followed a set's iteration order, which changes with each process's string
    # hashing (PYTHONHASHSEED): one brief could come out with different doors run to run.
    code = (
        "import json; from app.plan_ai import EXAMPLE_BRIEF; "
        "from app.plan_layout import PlanBrief, layout_brief; "
        "print(json.dumps(layout_brief(PlanBrief.model_validate(EXAMPLE_BRIEF))['openings']))"
    )
    api = Path(__file__).resolve().parents[1]
    outs = {
        subprocess.run(
            [sys.executable, "-c", code],
            cwd=api,
            env={**os.environ, "PYTHONHASHSEED": seed},
            capture_output=True,
            text=True,
            check=True,
        ).stdout
        for seed in ("1", "2", "3", "4")
    }
    assert len(outs) == 1


def test_a_garage_gets_an_overhead_door_and_isnt_reported_as_not_drawn():
    import copy

    from app.plan_ai import EXAMPLE_BRIEF, not_drawn

    brief = copy.deepcopy(EXAMPLE_BRIEF)
    brief["rows"][0]["rooms"].append({"name": "Garage", "type": "garage", "width": 6.5})
    brief["width"] += 6.5
    plan = plan_of(brief)
    doors = [o for o in plan.openings if o.room == "garage" and o.type == "garage_door"]
    assert len(doors) == 1 and doors[0].width == 4.877 and doors[0].height == 2.134
    assert validate_plan(plan) == []
    assert not_drawn("a ranch with an attached garage") == []
    assert "carport" in not_drawn("a ranch with a carport")[0]
