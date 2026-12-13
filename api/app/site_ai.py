"""The AI site editor: a description of a change to the land and buildings, turned by a local
model into a list of the app's own edit actions (place a block, design a building, level a
pad, dig a pond, plant trees...). The model never draws anything: it picks actions and their
sizes and places, this module checks them against the layout it was shown, and the app carries
them out with its own geometry, then measures and checks the result.

Places are absolute (metres east and south of the site point, as the land layout) or relative to
something already there ("8 m south of the house"), which the app works out exactly.
"""

import json
import re
from typing import Annotated, Literal

import httpx
from pydantic import BaseModel, Field, ValidationError

from app.brief import pick_model
from app.config import Settings
from app.models import BlockType, Model
from app.plan_ai import MAX_ATTEMPTS, _ask

Direction = Literal[
    "north", "south", "east", "west", "northeast", "northwest", "southeast", "southwest"
]


class Near(Model):
    """Beside something: `gap` metres of clear ground between its edge and the new thing's."""

    of: str = Field(
        min_length=1,
        max_length=40,
        description="An id from the layout, a ref given to an earlier action in this reply, "
        "or 'site' (the site point)",
    )
    dir: Direction
    gap: float = Field(ge=0, le=500)


class Where(Model):
    """Either x and z (metres east and south of the site point), or near."""

    x: float | None = Field(default=None, ge=-3000, le=3000)
    z: float | None = Field(default=None, ge=-3000, le=3000)
    near: Near | None = None


class Shape(Model):
    kind: Literal["rect", "ellipse"] = "rect"
    w: float = Field(gt=0, le=400, description="East-west size before turning, metres")
    d: float = Field(gt=0, le=400, description="North-south size before turning, metres")
    turn_deg: float = Field(default=0, ge=-360, le=360)


class _Action(Model):
    ref: str | None = Field(
        default=None,
        max_length=40,
        description="A name later actions in this reply can use in near.of",
    )
    name: str | None = Field(default=None, max_length=60)


class PlaceBlock(_Action):
    op: Literal["place_block"]
    type: BlockType
    where: Where
    turn_deg: float = Field(default=0, ge=-360, le=360)
    design: str | None = Field(
        default=None,
        max_length=300,
        description="For a building: what to design (rooms, size), drafted by the plan designer",
    )
    kw: float | None = Field(default=None, ge=0, le=200, description="Solar rows: kW DC")


class Shift(Model):
    """A move from where the thing stands now: a direction and metres."""

    dir: Direction
    m: float = Field(gt=0, le=500)


class MoveBlock(_Action):
    op: Literal["move_block"]
    id: str
    where: Where | None = None
    by: Shift | None = Field(
        default=None, description="Shift from where it stands now: {dir, m} ('20 m north')"
    )
    turn_deg: float | None = Field(default=None, ge=-360, le=360)


class RemoveBlock(_Action):
    op: Literal["remove_block"]
    id: str


class LevelPad(_Action):
    op: Literal["level_pad"]
    under: str | None = Field(
        default=None,
        description="A building's id or ref: the pad is its footprint plus `margin`",
    )
    margin: float = Field(default=3, ge=0, le=30)
    where: Where | None = None
    shape: Shape | None = None


class Dig(_Action):
    op: Literal["dig"]
    kind: Literal["pond", "hole", "pool"]
    where: Where
    shape: Shape
    depth: float = Field(gt=0, le=20)
    water: bool = True


class Raise(_Action):
    op: Literal["raise"]
    where: Where
    shape: Shape
    height: float = Field(gt=0, le=20)


class ClearTrees(_Action):
    op: Literal["clear_trees"]
    where: Where
    shape: Shape


class PlantTrees(_Action):
    op: Literal["plant_trees"]
    kind: Literal["fruit", "shade", "conifer"]
    where: Where
    shape: Shape
    spacing: float | None = Field(default=None, ge=1, le=50)
    height: float | None = Field(default=None, gt=0, le=40)


class RemoveEdit(_Action):
    op: Literal["remove_edit"]
    id: str


class GradeDrive(_Action):
    op: Literal["grade_drive"]
    to: str = Field(description="The block id or ref it leads to, or 'site'")
    start: Where | None = Field(
        default=None,
        alias="from",
        description="Where it starts; leave out to start at the nearest mapped road",
    )
    via: list[Where] = Field(default=[], max_length=5, description="Bends along the way")
    width: float | None = Field(default=None, ge=2, le=12)
    surface: Literal["gravel", "paved", "dirt"] = "gravel"
    max_grade_pct: float | None = Field(default=None, ge=2, le=30)
    shared: bool = Field(default=False, description="A shared road serving the parcel's lots")


class PinNote(_Action):
    op: Literal["pin_note"]
    text: str = Field(min_length=1, max_length=500)
    where: Where


class DigSwale(_Action):
    op: Literal["dig_swale"]
    along: list[Where] = Field(min_length=2, max_length=12)
    depth: float = Field(default=0.4, gt=0, le=3)
    ditch: bool = Field(default=False, description="Steep sides (a ditch) instead of a swale")


class LaySurface(_Action):
    op: Literal["lay_surface"]
    material: Literal["lawn", "garden", "gravel", "paving", "mulch"]
    where: Where
    shape: Shape


class BuildFence(_Action):
    op: Literal["build_fence"]
    kind: Literal["wire", "rail", "board", "deer"]
    around: str | None = Field(
        default=None, description="A block or edit id or ref to fence round, or 'parcel'"
    )
    margin: float | None = Field(default=None, ge=0, le=50)
    along: list[Where] = Field(default=[], max_length=20, description="Or the points it runs along")
    height: float | None = Field(default=None, gt=0, le=5)


class AdoptExisting(_Action):
    op: Literal["adopt_existing"]
    structure_id: str = Field(description="A mapped structure's id from the list")
    storeys: int | None = Field(default=None, ge=1, le=10, description="Only if the person said")


class ChangeExisting(_Action):
    op: Literal["change_existing"]
    id: str = Field(description="An existing building's block id or ref")
    storeys: int | None = Field(default=None, ge=1, le=10)
    add_storeys: int | None = Field(default=None, ge=0, le=5)
    demolish: bool | None = None


Action = Annotated[
    PlaceBlock
    | MoveBlock
    | RemoveBlock
    | LevelPad
    | Dig
    | Raise
    | ClearTrees
    | PlantTrees
    | RemoveEdit
    | GradeDrive
    | LaySurface
    | DigSwale
    | PinNote
    | BuildFence
    | AdoptExisting
    | ChangeExisting,
    Field(discriminator="op"),
]


class EditReply(BaseModel):
    actions: list[Action] = Field(min_length=1, max_length=20)
    summary: str = Field(default="", max_length=300)


# --- What the model is shown --------------------------------------------------------------


class ContextBlock(Model):
    id: str = Field(max_length=40)
    type: BlockType
    name: str | None = Field(default=None, max_length=80)
    x: float
    z: float
    w: float = Field(ge=0, le=400)
    d: float = Field(ge=0, le=400)
    turn_deg: float = 0
    # Existing buildings: storeys as the person set them (None: unknown), floors to add.
    storeys: int | None = None
    added_storeys: int | None = None
    demolish: bool | None = None


class ContextStructure(Model):
    """A mapped building that isn't in the layout yet."""

    id: str = Field(max_length=40)
    use: str | None = Field(default=None, max_length=80)
    x: float
    z: float
    area_m2: float | None = None
    height_m: float | None = None


class ContextEdit(Model):
    id: str = Field(max_length=40)
    type: str = Field(max_length=20)
    label: str = Field(max_length=80)
    x: float
    z: float
    w: float = Field(ge=0, le=400)
    d: float = Field(ge=0, le=400)


class TerrainCell(Model):
    x: float
    z: float
    height: float
    slope_pct: float | None = None


class EditContext(Model):
    blocks: list[ContextBlock] = Field(default=[], max_length=200)
    edits: list[ContextEdit] = Field(default=[], max_length=200)
    structures: list[ContextStructure] = Field(default=[], max_length=100)
    parcel: list[tuple[float, float]] | None = Field(default=None, max_length=2000)
    terrain: list[TerrainCell] = Field(default=[], max_length=400)
    terrain_source: str | None = Field(default=None, max_length=200)


class EditRequest(Model):
    prompt: str = Field(min_length=3, max_length=2000)
    context: EditContext = EditContext()


class SiteEdit(BaseModel):
    actions: list[dict]
    summary: str | None
    model: str
    attempts: int
    notes: list[str]


class EditRejected(Exception):
    def __init__(self, errors: list[str]):
        super().__init__("; ".join(errors))
        self.errors = errors


SYSTEM = """You edit a homestead site plan by choosing actions from a fixed list. You never \
draw anything yourself: the app carries out each action exactly, measures it and checks it.

The land frame: x is metres EAST of the site point, z is metres SOUTH of it (north is -z).
Turns are degrees, as a block turns. A shape's w runs east-west and d north-south before
turning. Place things with `where`: either x and z, or `near` (beside an existing thing: its
id, a direction, and the gap in metres of clear ground between the two edges). Use near for
anything described relative to something else.

Actions:
- place_block: a block of a type from the list. For a building with rooms (house, cabin,
  commons, workshop, greenhouse, garage) put what to design in `design` ("3 bedrooms, 2 baths, open
  kitchen"); the plan designer drafts it. The barn is a fixed 40 x 30 ft pole barn. Give a
  block a `ref` if later actions refer to it.
- move_block / remove_block: an existing block, by id. To shift a block from where it
  stands ("move the house 20 m north", "a bit east"), give `by`: {"dir": "north", "m": 20};
  never `where` near the block itself or near the site point for that. Use `where` only to
  move it to a new spot ("next to the barn", "to the site point").
- level_pad: flat ground. `under` a building (id or ref) makes the pad its footprint plus
  `margin`; or give `where` and `shape`.
- dig: kind "pond" (gentle banks, water), "hole" (steep sides, e.g. a cellar dig) or "pool"
  (a swimming pool, filled), with `shape` and `depth` in metres.
- dig_swale: a shallow channel `along` two or more points, to lead water away or into a pond;
  `ditch: true` for steep sides.
- raise: a berm or mound of `height` metres.
- clear_trees / plant_trees: kind "fruit" (orchard), "shade" or "conifer" (windbreak); a narrow
  shape plants a single row.
- remove_edit: an existing land edit, by id.
- grade_drive: a driveway `to` a block (id or ref) or 'site'. It starts at the nearest mapped
  road unless `from` is given; `via` adds bends. It is graded to `max_grade_pct` (default 10).
  `shared: true` makes it the shared road for lots split off the parcel.
- pin_note: a note on a spot (`text`, `where`), for things to remember: a tree to keep, wet
  ground, a view. Notes don't change the land.
- lay_surface: lawn, garden (beds), gravel, paving (a patio) or mulch, with `where` and `shape`.
- build_fence: kind wire, rail, board or deer, `around` a block or edit (with `margin` metres)
  or 'parcel' (along the property line), or `along` two or more points.
- adopt_existing: bring a mapped building (from "Mapped buildings") into the layout, by its
  structure id, so it can be changed. Set storeys only if the person said how many.
- change_existing: an existing building in the layout (type existing): set its storeys, add
  storeys on top (add_storeys), or demolish it. `storeys` is how many it has NOW; new floors
  go in add_storeys ("single storey, add a second" is storeys 1 on adopt_existing, then
  add_storeys 1). To add a floor to a mapped building that isn't
  in the layout yet, adopt it with a ref first, then change it.

Never work out coordinates for a place described relative to something ("30 m south of the
cabin", "north of the house"): use `near`, and the app measures it. A pad for a building goes
`under` it. Example, for "a cabin 25 m east of the site point on a level pad, and a pond 30 m
south of the cabin":
{"actions": [
 {"op": "place_block", "ref": "cabin", "type": "cabin", "design": "2 bedrooms",
  "where": {"near": {"of": "site", "dir": "east", "gap": 25}}},
 {"op": "level_pad", "under": "cabin", "margin": 3},
 {"op": "dig", "kind": "pond", "depth": 1.5, "shape": {"kind": "ellipse", "w": 18, "d": 12},
  "where": {"near": {"of": "cabin", "dir": "south", "gap": 30}}}],
 "summary": "Added a cabin on a level pad east of the house, with a pond south of it."}
Trees go in with plant_trees (a row is a long, narrow shape), not as tree blocks.
Wells, septic systems, tanks, cisterns and solar rows are blocks: place them with place_block
(type well, septic, tank, cistern, solar_row), never as a note. Put a septic system downhill
of the house it serves (near the house, "dir" toward lower ground) and a well at least 30 m
from any septic system. A solar_row takes `kw`: give the size asked for; above 6 kW, place
several rows side by side, each with its share.
If a request can't be done on this land (off the parcel, a tower or a building far bigger than
a homestead's, something the actions can't make), make no actions and say why in the summary.

Rules:
- Only use ids that are in the layout below, or refs you set earlier in this reply.
- Keep new things inside the parcel when there is one.
- Wells stay at least 30 m from septic systems; septic fields go downhill of buildings.
- Prefer gentle slopes for buildings and pads; ponds belong in low ground.
- Write no numbers in `summary`: one plain sentence saying what you changed. The app reports
  the sizes, volumes and checks itself."""


def _fmt(v: float) -> str:
    return f"{v:.1f}".rstrip("0").rstrip(".")


def describe(ctx: EditContext) -> str:
    """The layout as text for the model."""
    lines = []
    if ctx.parcel:
        xs = [p[0] for p in ctx.parcel]
        zs = [p[1] for p in ctx.parcel]
        corners = " ".join(f"({_fmt(x)},{_fmt(z)})" for x, z in ctx.parcel[:40])
        lines.append(
            f"Parcel boundary (x,z): {corners}. It spans x {_fmt(min(xs))} to {_fmt(max(xs))}, "
            f"z {_fmt(min(zs))} to {_fmt(max(zs))}."
        )
    else:
        lines.append("Parcel boundary: unknown.")
    if ctx.blocks:
        lines.append("Blocks:")
        for b in ctx.blocks:
            name = f' "{b.name}"' if b.name else ""
            extra = ""
            if b.type == "existing":
                extra = (f", {b.storeys} storeys" if b.storeys else ", storeys unknown") + (
                    f", {b.added_storeys} to add" if b.added_storeys else ""
                )
                extra += ", to be demolished" if b.demolish else ""
            elif b.storeys:
                extra = f", {b.storeys} storeys (designed)"
            lines.append(
                f"- id {b.id}: {b.type}{name} at ({_fmt(b.x)},{_fmt(b.z)}), "
                f"{_fmt(b.w)} x {_fmt(b.d)} m, turned {_fmt(b.turn_deg)} deg{extra}"
            )
    else:
        lines.append("Blocks: none yet.")
    if ctx.structures:
        lines.append("Mapped buildings not in the layout (FEMA USA Structures):")
        for st in ctx.structures:
            area = f", {_fmt(st.area_m2)} m2" if st.area_m2 else ""
            height = f", {_fmt(st.height_m)} m tall" if st.height_m else ", height unknown"
            lines.append(
                f"- structure {st.id}: {st.use or 'building'} at ({_fmt(st.x)},{_fmt(st.z)})"
                f"{area}{height}"
            )
    if ctx.edits:
        lines.append("Land edits:")
        for e in ctx.edits:
            lines.append(
                f"- id {e.id}: {e.label} ({e.type}) at ({_fmt(e.x)},{_fmt(e.z)}), "
                f"{_fmt(e.w)} x {_fmt(e.d)} m"
            )
    if ctx.terrain:
        src = f" ({ctx.terrain_source})" if ctx.terrain_source else ""
        lines.append(
            f"Ground{src}, height in metres relative to the site point and slope in percent, at:"
        )
        for c in ctx.terrain:
            slope = "" if c.slope_pct is None else f", {_fmt(c.slope_pct)}%"
            lines.append(f"  ({_fmt(c.x)},{_fmt(c.z)}): {_fmt(c.height)} m{slope}")
    return "\n".join(lines)


def check(reply: EditReply, ctx: EditContext, notes: list[str] | None = None) -> list[str]:
    """Ids and refs that don't exist, and places that aren't given. Harmless slips are fixed in
    place and said in `notes` (a design on a block that has no rooms)."""
    blocks = {b.id for b in ctx.blocks}
    existing = {b.id for b in ctx.blocks if b.type == "existing"}
    mapped = {st.id for st in ctx.structures}
    edits = {e.id for e in ctx.edits}
    adopted: set[str] = set()
    refs: set[str] = set()
    errors = []
    notes = notes if notes is not None else []
    # The block types with a floor plan to design (the barn is a fixed pole barn).
    buildings = {"house", "cabin", "commons", "workshop", "greenhouse", "garage"}

    def where_ok(i: int, w: Where | None, what: str) -> None:
        if w is None:
            errors.append(f"Action {i}: {what} needs `where`")
            return
        if w.near is not None:
            if w.near.of not in blocks | edits | refs | {"site"}:
                errors.append(f"Action {i}: near.of {w.near.of!r} isn't in the layout")
        elif w.x is None or w.z is None:
            errors.append(f"Action {i}: `where` needs both x and z, or near")

    for i, a in enumerate(reply.actions, 1):
        if isinstance(a, PlaceBlock):
            where_ok(i, a.where, "place_block")
            if a.design and a.type not in buildings:
                notes.append(
                    f"Ignored a design for a {a.type} (only buildings with rooms have one)."
                )
                a.design = None
        elif isinstance(a, MoveBlock | RemoveBlock):
            if a.id not in blocks:
                errors.append(f"Action {i}: there's no block with id {a.id!r}")
            if isinstance(a, MoveBlock) and a.where is not None:
                where_ok(i, a.where, "move_block")
        elif isinstance(a, LevelPad):
            if a.under is not None:
                if a.under not in blocks | refs:
                    errors.append(f"Action {i}: level_pad under {a.under!r}: no such building")
            elif a.where is None or a.shape is None:
                errors.append(f"Action {i}: level_pad needs `under`, or `where` and `shape`")
            else:
                where_ok(i, a.where, "level_pad")
        elif isinstance(a, RemoveEdit):
            if a.id not in edits:
                errors.append(f"Action {i}: there's no land edit with id {a.id!r}")
        elif isinstance(a, GradeDrive):
            if a.to not in blocks | edits | refs | {"site"}:
                errors.append(f"Action {i}: grade_drive to {a.to!r}: nothing by that id")
            for w in ([a.start] if a.start else []) + a.via:
                where_ok(i, w, "grade_drive")
        elif isinstance(a, DigSwale):
            for w in a.along:
                where_ok(i, w, "dig_swale")
        elif isinstance(a, PinNote):
            where_ok(i, a.where, "pin_note")
        elif isinstance(a, BuildFence):
            if a.around is not None:
                if a.around != "parcel" and a.around not in blocks | edits | refs:
                    errors.append(
                        f"Action {i}: build_fence around {a.around!r}: nothing by that id"
                    )
                elif a.around == "parcel" and ctx.parcel is None:
                    errors.append(
                        f"Action {i}: build_fence around the parcel: its boundary is unknown"
                    )
            elif len(a.along) < 2:
                errors.append(
                    f"Action {i}: build_fence needs `around`, or `along` two or more points"
                )
            for w in a.along:
                where_ok(i, w, "build_fence")
        elif isinstance(a, AdoptExisting):
            if a.structure_id not in mapped:
                errors.append(f"Action {i}: there's no mapped structure {a.structure_id!r}")
            if a.ref:
                adopted.add(a.ref)
        elif isinstance(a, ChangeExisting):
            if a.id not in existing | adopted:
                errors.append(
                    f"Action {i}: {a.id!r} isn't an existing building in the layout "
                    "(adopt a mapped one first)"
                )
        else:
            where_ok(i, a.where, a.op)
        if a.ref:
            refs.add(a.ref)
    return errors


# What models call the site point.
SITE_ALIASES = {"site", "site_point", "site point", "the site point", "origin", "site_origin"}


def _normalise(reply: EditReply, notes: list[str]) -> None:
    """Mechanical fixes: the site point's other names, and a placed block without a ref gets its
    type as one (so "level_pad under cabin" finds the cabin just placed)."""
    taken = {a.ref for a in reply.actions if a.ref}
    for a in reply.actions:
        if isinstance(a, PlaceBlock) and not a.ref and a.type not in taken:
            a.ref = a.type
            taken.add(a.type)
        where = getattr(a, "where", None)
        # "Move X 20 m north" written as near X itself: a shift from where it stands.
        if isinstance(a, MoveBlock) and where is not None and where.near is not None:
            if where.near.of == a.id and a.by is None and where.near.gap > 0:
                a.by = Shift(dir=where.near.dir, m=where.near.gap)
                a.where = None
                where = None
        if where is not None and where.near is not None:
            if where.near.of.strip().lower() in SITE_ALIASES:
                where.near.of = "site"


def _summary(text: str) -> str | None:
    text = " ".join(text.split())[:300]
    return None if not text or re.search(r"\d", text) else text


# Buildings beyond a homestead: more storeys than a plan here holds (three), towers, blocks
# of flats. Refused before the model is asked, so nothing is placed in their stead.
BEYOND = re.compile(
    r"\b(?:([4-9]|[1-9]\d+)[\s-]*(?:storey|story|stories|storeys|floor)s?\b|"
    r"(?:tower|skyscraper|high[- ]rise|apartment (?:building|block|complex|tower)|"
    r"block of flats|stadium|airport|factory|shopping (?:mall|centre|center))s?\b)",
    re.I,
)


def beyond(prompt: str) -> str | None:
    m = BEYOND.search(prompt)
    if not m:
        return None
    return (
        f'Not done: "{m.group(0)}" is beyond what Havenland plans. It lays out homesteads: '
        "houses, cabins and outbuildings up to three storeys."
    )


async def plan_edit(client: httpx.AsyncClient, settings: Settings, req: EditRequest) -> SiteEdit:
    model = await pick_model(client, settings)
    if refusal := beyond(req.prompt):
        return SiteEdit(actions=[], summary=None, model=model, attempts=0, notes=[refusal])
    task = (
        f"The layout now:\n{describe(req.context)}\n\nThe change asked for: {req.prompt}\n\n"
        "Answer with the actions that make it."
    )
    messages = [{"role": "system", "content": SYSTEM}, {"role": "user", "content": task}]
    schema = EditReply.model_json_schema()
    notes: list[str] = []
    errors: list[str] = []
    for attempt in range(1, MAX_ATTEMPTS + 1):
        text = await _ask(client, settings, model, messages, schema)
        try:
            reply = EditReply.model_validate(json.loads(text))
            fixed: list[str] = []
            _normalise(reply, fixed)
            errors = check(reply, req.context, fixed)
        except json.JSONDecodeError as err:
            errors = [f"Not valid JSON: {err.msg}"]
        except ValidationError as err:
            errors = [
                f"{'.'.join(str(p) for p in e['loc'])}: {e['msg']}" for e in err.errors()[:12]
            ]
        if not errors:
            return SiteEdit(
                actions=[a.model_dump(exclude_none=True, by_alias=True) for a in reply.actions],
                summary=_summary(reply.summary),
                model=model,
                attempts=attempt,
                notes=notes + fixed,
            )
        notes.append(f"Reply {attempt} had {len(errors)} problem(s); asked the model to fix them.")
        messages += [
            {"role": "assistant", "content": text},
            {
                "role": "user",
                "content": "Those actions have problems:\n- "
                + "\n- ".join(errors[:12])
                + "\nReturn the whole corrected list of actions.",
            },
        ]
    raise EditRejected(errors)
