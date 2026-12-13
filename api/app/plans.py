"""Building plans (Phase 7): the Python mirror of web/src/building/plan.ts.

The API validates every plan it stores or generates with the same rules as the web app:
rooms tile a rectangular footprint, openings fit their walls, windows sit on outside walls,
and every room is reachable from outside through doors. tests/test_plans.py checks this file
against the web app's templates so the two stay in step.
"""

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

RoomType = Literal[
    "living",
    "kitchen",
    "dining",
    "bedroom",
    "bath",
    "hall",
    "office",
    "storage",
    "utility",
    "workshop",
    "greenhouse",
    "commons",
    "stair",
    "garage",
]
Side = Literal["n", "s", "e", "w"]
OpeningType = Literal["door", "window", "glass_door", "garage_door"]
RoofType = Literal["gable", "hip", "shed", "flat"]

EXTERIOR_MATERIALS = (
    "cedar_siding weathered_siding black_planks white_planks stucco brick concrete "
    "corrugated_metal glass"
).split()
ROOF_MATERIALS = "standing_seam slate clay_tile glass".split()
FLOOR_MATERIALS = "oak_floor plank_floor tile_floor terrazzo concrete_floor".split()
TRIM_MATERIALS = "black_planks white_planks cedar_siding weathered_siding".split()

EPS = 0.01

# US stock door sizes in metres, to the millimetre (as web/src/building/plan.ts STOCK_DOORS):
# hinged 2'-6", 2'-8", 3'-0"; sliding glass 5'-0", 6'-0", 8'-0"; all 6'-8" high.
STOCK_DOOR_HEIGHT = 2.032
STOCK_DOOR_WIDTHS = {"door": (0.762, 0.813, 0.914), "glass_door": (1.524, 1.829, 2.438)}
# Overhead sectional garage doors: 8', 9' and 16' wide, 7'-0" high.
GARAGE_DOOR_WIDTHS = (2.438, 2.743, 4.877)
GARAGE_DOOR_HEIGHT = 2.134


class Finite(BaseModel):
    """Plans refuse NaN and Infinity (see app.models.Model)."""

    model_config = ConfigDict(allow_inf_nan=False)


class Room(Finite):
    id: str = Field(min_length=1, max_length=40)
    name: str = Field(min_length=1, max_length=60)
    type: RoomType
    x: float
    y: float
    w: float = Field(gt=0)
    d: float = Field(gt=0)


class Opening(Finite):
    id: str = Field(min_length=1, max_length=40)
    type: OpeningType
    room: str
    side: Side
    offset: float = Field(ge=0)
    width: float = Field(gt=0, le=6)
    height: float = Field(gt=0, le=5)
    sill: float = Field(ge=0, le=3)
    # Hinged doors: hinges on the side's start (west or north; the default) or end jamb.
    hinge: Literal["start", "end"] | None = None


class Dormer(Finite):
    """A dormer on a gable roof's slope (the web app's roof.ts checks it fits the roof)."""

    id: str = Field(min_length=1, max_length=40)
    kind: Literal["shed", "gable"]
    side: Literal["n", "s", "e", "w"]
    offset: float = Field(ge=0, le=100)
    width: float = Field(ge=1.2, le=30)
    front: float = Field(ge=0.9, le=2.4)


class Roof(Finite):
    type: RoofType
    pitch_deg: float = Field(ge=0, le=60)
    ridge: Literal["x", "y"]
    overhang: float = Field(ge=0, le=1.5)
    dormers: list[Dormer] | None = Field(
        default=None, max_length=12, exclude_if=lambda v: v is None
    )


class Materials(Finite):
    exterior: str
    roof: str
    floor: str
    trim: str


# At most three storeys: the ground floor and two more (as plan.ts MAX_UPPER_FLOORS).
MAX_UPPER_FLOORS = 2


class Furnishing(Finite):
    """A piece of furniture or a fixture placed by hand (the web app's fixtures.ts kinds): its
    room, centre on the plan, own width and depth, and turn (radians, 0 faces south)."""

    id: str = Field(min_length=1, max_length=40)
    kind: str = Field(min_length=1, max_length=40)
    room: str = Field(min_length=1, max_length=40)
    x: float
    y: float
    w: float = Field(gt=0, le=12)
    d: float = Field(gt=0, le=12)
    rot: float = Field(ge=-7, le=7)


MAX_FURNITURE = 300


class Floor(Finite):
    """An upper floor: rooms tiling the same footprint, and their doors and windows."""

    rooms: list[Room]
    openings: list[Opening]
    furniture: list[Furnishing] | None = Field(
        default=None, max_length=MAX_FURNITURE, exclude_if=lambda v: v is None
    )


class Basement(Finite):
    """A basement under the footprint, its floor this far below the highest ground under it."""

    depth: float = Field(ge=1.5, le=4)


class BuildingPlan(Finite):
    version: Literal[1] = 1
    name: str = Field(min_length=1, max_length=80)
    width: float
    depth: float
    wall_height: float
    # The ground floor.
    rooms: list[Room]
    openings: list[Opening]
    # Upper floors, bottom up. Drawn and edited in the app; the AI drafts one storey.
    floors: list[Floor] = Field(default_factory=list, max_length=MAX_UPPER_FLOORS)
    roof: Roof
    materials: Materials
    basement: Basement | None = Field(default=None, exclude_if=lambda v: v is None)
    # The ground floor's furniture placed by hand; absent: furnished from the rooms.
    furniture: list[Furnishing] | None = Field(
        default=None, max_length=MAX_FURNITURE, exclude_if=lambda v: v is None
    )


def single_storey_schema() -> dict:
    """The plan schema the model is given: one storey (no `floors`, no `basement`)."""
    schema = BuildingPlan.model_json_schema()
    schema["properties"].pop("floors", None)
    schema.get("$defs", {}).pop("Floor", None)
    # A basement is the person's call on the real ground, not the model's.
    schema["properties"].pop("basement", None)
    schema.get("$defs", {}).pop("Basement", None)
    schema["properties"].pop("furniture", None)
    schema.get("$defs", {}).get("Roof", {}).get("properties", {}).pop("dormers", None)
    schema.get("$defs", {}).pop("Dormer", None)
    schema.get("$defs", {}).pop("Furnishing", None)
    return schema


def floor_name(level: int) -> str:
    return "Ground floor" if level == 0 else f"Floor {level + 1}"


def level_plans(plan: BuildingPlan) -> list[BuildingPlan]:
    """Each floor as a single-storey plan (as plan.ts levelPlan)."""
    base = plan.model_copy(update={"floors": []})
    return [base] + [
        base.model_copy(update={"rooms": f.rooms, "openings": f.openings}) for f in plan.floors
    ]


def _overlap(a: Room, b: Room) -> float:
    ox = min(a.x + a.w, b.x + b.w) - max(a.x, b.x)
    oy = min(a.y + a.d, b.y + b.d) - max(a.y, b.y)
    return ox * oy if ox > 0 and oy > 0 else 0.0


def _side_segment(r: Room, side: str) -> tuple[str, float, float, float]:
    """(orientation, line position, from, to) of a room side."""
    if side == "n":
        return "h", r.y, r.x, r.x + r.w
    if side == "s":
        return "h", r.y + r.d, r.x, r.x + r.w
    if side == "w":
        return "v", r.x, r.y, r.y + r.d
    return "v", r.x + r.w, r.y, r.y + r.d


def _side_length(r: Room, side: str) -> float:
    return r.w if side in ("n", "s") else r.d


def _exterior(plan: BuildingPlan, orient: str, at: float) -> bool:
    edge = plan.depth if orient == "h" else plan.width
    return abs(at) < EPS or abs(at - edge) < EPS


OUTSIDE = "__outside__"


def door_links(plan: BuildingPlan) -> list[tuple[str, str]]:
    rooms = {r.id: r for r in plan.rooms}
    links = []
    for o in plan.openings:
        if o.type == "window" or o.room not in rooms:
            continue
        room = rooms[o.room]
        orient, at, start, _ = _side_segment(room, o.side)
        if _exterior(plan, orient, at):
            links.append((room.id, OUTSIDE))
            continue
        mid = start + o.offset + o.width / 2
        for other in plan.rooms:
            if other.id == room.id:
                continue
            for side in "nsew":
                so, sat, sfrom, sto = _side_segment(other, side)
                if so == orient and abs(sat - at) < EPS and sfrom < mid < sto:
                    links.append((room.id, other.id))
    return links


MIN_OPENING_M = 0.3  # narrower or shorter isn't a door or window


def validate_plan(plan: BuildingPlan) -> list[str]:
    """Every floor's rules, and each upper floor's stair over a stair below (as plan.ts)."""
    levels = level_plans(plan)
    if len(levels) == 1:
        return _check_level(plan, upper=False)
    errors: list[str] = []
    for k, lv in enumerate(levels):
        errors += [f"{floor_name(k)}: {e}" for e in _check_level(lv, upper=k > 0)]
        if k == 0:
            continue
        below = [r for r in levels[k - 1].rooms if r.type == "stair"]
        here = [r for r in lv.rooms if r.type == "stair"]
        if not below:
            errors.append(
                f"{floor_name(k - 1)} needs a stair room to reach {floor_name(k).lower()}"
            )
        elif not here:
            errors.append(f"{floor_name(k)} needs a stair room where the stair arrives")
        elif not any(_overlap(a, b) > 1 for a in here for b in below):
            errors.append(f"{floor_name(k)}'s stair room isn't over the stair below")
    return errors


def _check_level(plan: BuildingPlan, upper: bool) -> list[str]:
    """One floor's rules. An upper floor is entered by its stair, not from outside."""
    errors: list[str] = []
    w, d, h = plan.width, plan.depth, plan.wall_height
    if not upper:
        if not 2 <= w <= 40:
            errors.append(f"Width {w:g} m must be 2-40 m")
        if not 2 <= d <= 40:
            errors.append(f"Depth {d:g} m must be 2-40 m")
        if not 2.2 <= h <= 6:
            errors.append(f"Wall height {h:g} m must be 2.2-6 m")
    if not plan.rooms:
        errors.append("A building needs at least one room")

    m = plan.materials
    for value, allowed, what in (
        (m.exterior, EXTERIOR_MATERIALS, "exterior"),
        (m.roof, ROOF_MATERIALS, "roof"),
        (m.floor, FLOOR_MATERIALS, "floor"),
        (m.trim, TRIM_MATERIALS, "trim"),
    ):
        if value not in allowed and not upper:
            errors.append(f"Unknown {what} material {value!r}; use one of {', '.join(allowed)}")

    ids = set()
    for r in plan.rooms:
        if r.id in ids:
            errors.append(f"Duplicate room id {r.id}")
        ids.add(r.id)
        if r.w < 1.2 - EPS or r.d < 1.2 - EPS:
            errors.append(f"{r.name} is too narrow (min 1.2 m)")
        if r.x < -EPS or r.y < -EPS or r.x + r.w > w + EPS or r.y + r.d > d + EPS:
            errors.append(f"{r.name} sticks out of the footprint")
    for i, a in enumerate(plan.rooms):
        for b in plan.rooms[i + 1 :]:
            ox = min(a.x + a.w, b.x + b.w) - max(a.x, b.x)
            oy = min(a.y + a.d, b.y + b.d) - max(a.y, b.y)
            if ox > EPS and oy > EPS:
                errors.append(f"{a.name} overlaps {b.name}")
    area = sum(r.w * r.d for r in plan.rooms)
    if abs(area - w * d) > 0.02 * w * d + EPS:
        errors.append(
            f"Rooms cover {area:.1f} m² of the {w * d:.1f} m² footprint; they must fill it"
        )

    rooms = {r.id: r for r in plan.rooms}
    for o in plan.openings:
        kind = o.type.replace("_", " ")
        room = rooms.get(o.room)
        if not room:
            errors.append(f"Opening {o.id} is on a missing room")
            continue
        length = _side_length(room, o.side)
        if o.offset < 0.1 - EPS or o.offset + o.width > length - 0.1 + EPS:
            errors.append(f"The {kind} on {room.name}'s {o.side} side doesn't fit")
        if o.sill + o.height > h - 0.1 + EPS:
            errors.append(f"The {kind} on {room.name} is taller than the wall")
        orient, at, _, _ = _side_segment(room, o.side)
        if o.type != "door" and not _exterior(plan, orient, at):
            errors.append(f"{room.name} has a {kind} on an inside wall")
        if o.type == "garage_door" and upper:
            errors.append(f"{room.name} has a garage door off the ground floor")
        if o.type == "garage_door" and o.sill > EPS:
            errors.append(f"The garage door on {room.name} must start at the floor")
        if o.width < MIN_OPENING_M - EPS or o.height < MIN_OPENING_M - EPS:
            errors.append(f"The {kind} on {room.name} is under {MIN_OPENING_M:g} m across")

    # Openings on the same wall line can't overlap, except a door both rooms list (one door).
    # Mirrors the designer's check (web/src/building/plan.ts).
    spans = []
    for o in plan.openings:
        room = rooms.get(o.room)
        if room:
            orient, at, start, _ = _side_segment(room, o.side)
            spans.append((o, room, orient, at, start + o.offset, start + o.offset + o.width))
    for i, (a, ra, oa, ata, fa, ta) in enumerate(spans):
        for b, rb, ob, atb, fb, tb in spans[i + 1 :]:
            if oa != ob or abs(ata - atb) > EPS or min(ta, tb) - max(fa, fb) <= EPS:
                continue
            shared = (
                a.type == b.type
                and abs(fa - fb) <= EPS
                and abs(ta - tb) <= EPS
                and a.room != b.room
            )
            if not shared:
                errors.append(
                    f"The {a.type.replace('_', ' ')} on {ra.name}'s {a.side} side overlaps "
                    f"the {b.type.replace('_', ' ')} on {rb.name}'s {b.side} side"
                )

    links = door_links(plan)
    stairs = [r.id for r in plan.rooms if r.type == "stair"]
    if upper:
        if not stairs:
            return errors  # the stair check says so
        # A door out of an upper floor leads nowhere the plan draws.
        links = [pair for pair in links if OUTSIDE not in pair]
    elif not any(OUTSIDE in pair for pair in links):
        errors.append("The building needs an outside door")
    reach = set(stairs) if upper else {OUTSIDE}
    grew = True
    while grew:
        grew = False
        for a, b in links:
            if (a in reach) != (b in reach):
                reach.update((a, b))
                grew = True
    for r in plan.rooms:
        if r.id not in reach:
            errors.append(f"{r.name} can't be reached through a door")
    return errors
