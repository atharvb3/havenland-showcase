"""AI-drafted building plans (Phase 7): a local Ollama model writes the plan, the API checks it.

New designs: the model writes a short room brief (rows of rooms, north to south, with rough
sizes; Ollama structured outputs constrain it to the PlanBrief schema) and plan_layout turns it
into an exact plan, so rooms always tile the footprint and doors sit on shared walls.
Revisions: the model edits the full current plan (BuildingPlan schema), which is tidied
(snapped to 5 cm, openings pulled inside their walls).

Every result is validated with the same rules as the web app; failures go back to the model
with the exact errors, up to MAX_ATTEMPTS times. Free and local: nothing leaves the machine.
"""

import json
import re

import httpx
from pydantic import BaseModel, ValidationError

from app import claude_llm
from app.brief import NUM_CTX, OllamaUnavailable, gpu_option, pick_model
from app.config import Settings
from app.plan_layout import PlanBrief, layout_brief, plan_to_brief
from app.plans import (
    EXTERIOR_MATERIALS,
    FLOOR_MATERIALS,
    ROOF_MATERIALS,
    STOCK_DOOR_HEIGHT,
    STOCK_DOOR_WIDTHS,
    TRIM_MATERIALS,
    BuildingPlan,
    single_storey_schema,
    validate_plan,
)

MAX_ATTEMPTS = 3

SYSTEM = f"""You are an architect who designs small, practical, single-storey buildings for \
off-grid communities. You answer with ONE building plan as JSON matching the given schema.

Plan rules (they are checked; a plan that breaks them is rejected):
- Units are metres. The footprint is a rectangle `width` (east-west) x `depth` (north-south).
- Coordinates: origin at the north-west corner; x runs east, y runs south.
- `rooms` are axis-aligned rectangles (x, y, w, d) that TILE the footprint exactly: no gaps,
  no overlaps, every room inside it. Every room is at least 1.2 m on each side.
- Sensible sizes: bedroom >= 3.0 x 3.0, double bedroom >= 3.2 x 3.4, bath >= 1.8 x 2.2,
  kitchen >= 2.4 x 3.0, living >= 3.6 x 3.6, hall 1.2-2.0 wide.
- `openings` sit on a room side: `side` is n/s/e/w; `offset` is metres from the side's start
  (its WEST end for n/s sides, its NORTH end for e/w sides). It must satisfy
  0.1 <= offset and offset + width <= side length - 0.1.
- Windows and glass doors only on outside walls (sides on the footprint edge). Doors may be on
  inside walls; a door on a shared wall connects the two rooms.
- EVERY room must be reachable from outside through doors. At least one outside door.
- Standard sizes (US stock): door 0.914 x 2.032 (sill 0), bath door 0.813 x 2.032; glass_door
  1.829 x 2.032 (sill 0); garage_door 4.877 x 2.134 (16 x 7 ft, two cars) or 2.743 x 2.134
  (one car), sill 0, ground floor, outside walls only; window 1.2 x 1.3 with sill 0.9; small
  bath window 0.7 x 0.6 with sill 1.5. sill + height <= wall_height - 0.1.
- wall_height 2.6-3.2 for homes, 3.2-4 for halls and workshops.
- roof: type gable|hip|shed|flat, pitch_deg 15-35 (0 for flat), ridge "x" or "y" (along the
  longer side usually), overhang 0.3-0.7.
- materials: exterior one of {", ".join(EXTERIOR_MATERIALS)}; roof one of
  {", ".join(ROOF_MATERIALS)}; floor one of {", ".join(FLOOR_MATERIALS)}; trim one of
  {", ".join(TRIM_MATERIALS)}.
- Put living rooms and big windows on the south side (y = depth) for sun. Ids are short
  lowercase words. Give the building a short descriptive `name`."""


BRIEF_SYSTEM = f"""You are an architect who designs small, practical, single-storey buildings \
for off-grid communities. You answer with ONE room brief as JSON matching the given schema; \
the exact floor plan, doors and windows are drawn from it automatically.

How the brief works:
- Units are metres. The footprint is a rectangle `width` (east-west) x `depth` (north-south).
- `rows` go from NORTH to SOUTH and split the depth; each row's `depth` is its rough size.
- Each row's `rooms` go from WEST to EAST and split the full width; each room's `width` is its
  rough size. Sizes are scaled to fill exactly, so they only need to add up roughly.
- Doors are added between rooms that share at least 1.1 m of wall, through living rooms,
  kitchens and halls first. A bedroom that touches none of those opens off another bedroom or
  the bath, so bedrooms in the north row usually need a hall row (1.2-1.5 deep) or a living
  room right below them.
- Keep every room at least 1.2 m in each direction. Sensible sizes: bedroom >= 3.0 x 3.0,
  bath >= 1.8 x 2.2, kitchen >= 2.4 x 3.0, living >= 3.6 x 3.6.
- Put living rooms in the SOUTH row (last) for sun; bedrooms, baths and storage to the north.
  Set `large_south_windows` true when big south windows or a sunny room are asked for.
- wall_height 2.6-3.2 for homes, 3.2-4 for halls and workshops.
- roof: type gable|hip|shed|flat, pitch_deg 15-35 (0 for flat), ridge "x" or "y" (along the
  longer side usually), overhang 0.3-0.7.
- materials: exterior one of {", ".join(EXTERIOR_MATERIALS)}; roof one of
  {", ".join(ROOF_MATERIALS)}; floor one of {", ".join(FLOOR_MATERIALS)}; trim one of
  {", ".join(TRIM_MATERIALS)}.
- Give the building a short descriptive `name`; give rooms plain names ("Bedroom 2").
- Every room the description asks for gets its own entry: "3-bedroom" means three rooms of
  type "bedroom". A typical home has a north row of bedrooms and baths, a hall row, and a
  south row with the kitchen and living room."""

EXAMPLE_BRIEF = {
    "name": "Two-bedroom house",
    "width": 10,
    "depth": 8.5,
    "wall_height": 2.7,
    "rows": [
        {
            "depth": 3.4,
            "rooms": [
                {"name": "Bedroom 1", "type": "bedroom", "width": 3.8},
                {"name": "Bath", "type": "bath", "width": 2.4},
                {"name": "Bedroom 2", "type": "bedroom", "width": 3.8},
            ],
        },
        {"depth": 1.3, "rooms": [{"name": "Hall", "type": "hall", "width": 10}]},
        {
            "depth": 3.8,
            "rooms": [
                {"name": "Kitchen + dining", "type": "kitchen", "width": 4},
                {"name": "Living", "type": "living", "width": 6},
            ],
        },
    ],
    "large_south_windows": True,
    "roof": {"type": "gable", "pitch_deg": 25, "ridge": "x", "overhang": 0.5},
    "materials": {
        "exterior": "cedar_siding",
        "roof": "standing_seam",
        "floor": "oak_floor",
        "trim": "black_planks",
    },
}

BRIEF_HINT = (
    "Fix it by changing the rows and room sizes: a room that is too narrow or too small needs "
    "a bigger size, a deeper row, or fewer rooms in that row."
)


NUMBERS = {w: i for i, w in enumerate("one two three four five six seven eight".split(), 1)}
ASKED = {
    "bedroom": r"bed(?:room)?s?\b",
    "bath": r"(?:bath(?:room)?|wash ?room|toilet)s?\b",
}


# Plans here are small single-storey buildings: a description asking for more than this is
# answered at once instead of after three failed drafts.
MAX_ASKED = {"bedroom": 8, "bath": 6, "garage": 1}
# What a description can ask for that a plan here has no room type for.
NOT_DRAWN = {
    # A garage is drawn (a garage room with an overhead door); a carport isn't.
    "carport": r"\bcarports?\b",
    "porch, deck or patio": r"\b(?:porch(?:es)?|decks?|verandah?s?|patios?)\b",
    "upper floor or loft": r"\b(?:lofts?|attics?|upstairs|mezzanines?"
    r"|second (?:floor|stor(?:e)?y)|two[- ]stor(?:e)?y|(?:2|two)[- ]floors?)\b",
    "basement or cellar": r"\b(?:basements?|cellars?)\b",
    "pool": r"\b(?:swimming )?pools?\b",
}


def asked_counts(prompt: str) -> dict[str, int]:
    """Room counts the description names outright ("3-bedroom", "two bathrooms")."""
    counts = {}
    for kind, noun in ASKED.items():
        pattern = rf"\b(\d+|{'|'.join(NUMBERS)})[\s-]+{noun}"
        found = [m.group(1) for m in re.finditer(pattern, prompt.lower())]
        if found:
            counts[kind] = max(int(n) if n.isdigit() else NUMBERS[n] for n in found)
    # A garage asked for (any count of cars) is one garage room.
    if re.search(r"\bgarages?\b", prompt.lower()):
        counts["garage"] = 1
    return counts


SQFT_PER_M2 = 10.7639
SIZE_SLACK = 0.15  # a draft within 15% of "about N sq ft" is that size
AREA = re.compile(
    r"(?:(under|less than|below|at most|max(?:imum)?|no more than|up to)\s+)?"
    r"(?:about|around|roughly|approx(?:imately)?\.?\s*|~\s*)?"
    r"(\d{1,3}(?:,\d{3})+|\d+(?:\.\d+)?)\s*(sq\.?\s*ft|square\s+feet|sf|ft²|ft2|m²|m2|"
    r"sq\.?\s*m|square\s+met(?:er|re)s)\b",
    re.I,
)


def asked_area(prompt: str) -> tuple[float, bool] | None:
    """(floor area in m², whether it's a ceiling: "under 400 sq ft") the description names."""
    m = AREA.search(prompt)
    if not m:
        return None
    n = float(m.group(2).replace(",", ""))
    unit = m.group(3).lower()
    feet = "ft" in unit or "feet" in unit or unit == "sf"
    m2 = n / SQFT_PER_M2 if feet else n
    return m2, bool(m.group(1))


def floor_m2(plan: BuildingPlan) -> float:
    return sum(r.w * r.d for r in plan.rooms) + sum(
        r.w * r.d for f in (plan.floors or []) for r in f.rooms
    )


def size_errors(plan: BuildingPlan, asked: tuple[float, bool] | None) -> list[str]:
    """The draft's floor against the size asked for, in words the model can act on."""
    if not asked:
        return []
    want, ceiling = asked
    have = floor_m2(plan)
    if ceiling and have <= want:
        return []
    if not ceiling and abs(have - want) <= SIZE_SLACK * want:
        return []
    return [
        f"The description asks for {'at most' if ceiling else 'about'} {want:.0f} m² "
        f"({want * SQFT_PER_M2:.0f} sq ft) of floor; this draft has {have:.0f} m² "
        f"({have * SQFT_PER_M2:.0f} sq ft). Scale the footprint and the rooms to fit."
    ]


def too_many(asked: dict[str, int]) -> list[str]:
    return [
        f"{n} {'bathroom' if kind == 'bath' else kind}s is more than a plan here holds: "
        f"Havenland drafts single-storey buildings with up to {MAX_ASKED[kind]}"
        for kind, n in asked.items()
        if n > MAX_ASKED[kind]
    ]


def not_drawn(prompt: str) -> list[str]:
    """What the description asks for that the plan can't show, said rather than dropped."""
    found = [label for label, pattern in NOT_DRAWN.items() if re.search(pattern, prompt.lower())]
    if not found:
        return []
    return [f"Not drawn (plans here are single-storey rooms only): {'; '.join(found)}."]


# IRC R304.1 and R304.2: a habitable room at least 70 sq ft and 7 ft in each direction.
MIN_HABITABLE_M2 = 70 / 10.7639
MIN_HABITABLE_SIDE_M = 7 * 0.3048


def small_rooms(plan: BuildingPlan) -> list[str]:
    """Bedrooms too small to be bedrooms under the residential code."""
    return [
        f"{r.name} is {r.w:.2f} x {r.d:.2f} m: a bedroom needs at least "
        f"{MIN_HABITABLE_M2:.1f} m² (70 sq ft) and {MIN_HABITABLE_SIDE_M:.2f} m (7 ft) each way "
        "(IRC R304): make it bigger or another kind of room"
        for r in plan.rooms
        if r.type == "bedroom"
        and (r.w * r.d < MIN_HABITABLE_M2 - 0.01 or min(r.w, r.d) < MIN_HABITABLE_SIDE_M - 0.01)
    ]


def missing_rooms(plan: BuildingPlan, asked: dict[str, int]) -> list[str]:
    errors = small_rooms(plan)
    for kind, n in asked.items():
        have = sum(r.type == kind for r in plan.rooms)
        if have < n:
            label = "bathroom" if kind == "bath" else kind
            label += "" if n == 1 else "s"
            errors.append(f"The description asks for {n} {label} but the brief has {have}")
    return errors


class PlanDraft(BaseModel):
    plan: BuildingPlan
    model: str
    attempts: int
    notes: list[str]
    # For the person: what was asked but isn't drawn, and hand-placed openings a revision redrew.
    notices: list[str] = []


class PlanRejected(Exception):
    def __init__(self, errors: list[str], draft: dict | None, message: str | None = None):
        super().__init__("; ".join(errors))
        self.errors = errors
        self.draft = draft
        self.message = message


def _snap(v: float) -> float:
    return round(round(v / 0.05) * 0.05, 3)


STOCK_SNAP = 0.03  # a door this close to a US stock size is that size


def _door_size(o: dict, width: float, cap: float) -> float:
    """A door's width on a stock size when it's within 3 cm of one (and fits), else on the
    5 cm grid."""
    for stock in STOCK_DOOR_WIDTHS.get(o.get("type"), ()):
        if abs(width - stock) <= STOCK_SNAP and stock <= cap:
            return stock
    return _snap(width)


def tidy(raw: dict) -> dict:
    """Snap geometry to 5 cm and pull openings inside their walls (mechanical fixes only)."""
    for key in ("width", "depth"):
        if isinstance(raw.get(key), int | float):
            raw[key] = _snap(raw[key])
    rooms = {}
    for r in raw.get("rooms", []):
        for k in ("x", "y", "w", "d"):
            if isinstance(r.get(k), int | float):
                r[k] = _snap(r[k])
        rooms[r.get("id")] = r
    seen = set()
    for i, o in enumerate(raw.get("openings", [])):
        if o.get("id") in seen or not o.get("id"):
            o["id"] = f"o{i}"
        seen.add(o["id"])
        room = rooms.get(o.get("room"))
        if not room or not all(isinstance(o.get(k), int | float) for k in ("offset", "width")):
            continue
        side_len = room["w"] if o.get("side") in ("n", "s") else room["d"]
        cap = max(0.4, side_len - 0.2)
        o["width"] = _door_size(o, min(o["width"], cap), cap)
        if o.get("type") in STOCK_DOOR_WIDTHS and isinstance(o.get("height"), int | float):
            if abs(o["height"] - STOCK_DOOR_HEIGHT) <= STOCK_SNAP:
                o["height"] = STOCK_DOOR_HEIGHT
        # On the grid, but never past the wall's end (a stock width isn't on the grid).
        hi = max(0.1, side_len - 0.1 - o["width"])
        o["offset"] = round(min(_snap(max(o["offset"], 0.1)), hi), 3)
    return raw


async def _ask(client, settings: Settings, model: str, messages: list[dict], schema: dict) -> str:
    if settings.llm == "claude":
        # The plan is checked and retried below whatever comes back, so the schema rides as an
        # instruction (Ollama's JSON schemas use keywords Claude's structured outputs refuse).
        messages = [
            *messages[:-1],
            {
                "role": messages[-1]["role"],
                "content": f"{messages[-1]['content']}\n\nAnswer with JSON only, matching this "
                f"JSON schema:\n{json.dumps(schema)}",
            },
        ]
        try:
            text = await claude_llm.chat(
                settings, messages, purpose="floor plan", max_tokens=16000, effort="medium"
            )
        except claude_llm.ClaudeUnavailable as err:
            raise OllamaUnavailable(str(err)) from err
        m = re.search(r"\{.*\}", text, flags=re.S)  # tolerate a ```json fence around it
        return m.group(0) if m else text
    body = {
        "model": model,
        "messages": messages,
        "stream": False,
        "think": False,
        "format": schema,
        "options": {"temperature": 0.3, "num_ctx": NUM_CTX, **gpu_option(settings)},
    }
    try:
        res = await client.post(
            f"{settings.ollama_url}/api/chat", json=body, timeout=settings.ollama_timeout_s
        )
        res.raise_for_status()
    except httpx.HTTPError as err:
        raise OllamaUnavailable(f"Ollama request failed: {str(err) or type(err).__name__}") from err
    text = res.json().get("message", {}).get("content", "")
    return re.sub(r"<think>.*?</think>", "", text, flags=re.S).strip()


def _load(text: str) -> tuple[object, list[str]]:
    try:
        raw = json.loads(text)
    except json.JSONDecodeError as err:
        return None, [f"Not valid JSON: {err}"]
    for key in ("plan", "brief"):
        if isinstance(raw, dict) and isinstance(raw.get(key), dict):
            raw = raw[key]
    return raw, []


def _schema_errors(err: ValidationError) -> list[str]:
    return [f"{'.'.join(str(p) for p in e['loc'])}: {e['msg']}" for e in err.errors()[:12]]


def _check(raw: object) -> tuple[BuildingPlan | None, dict | None, list[str]]:
    try:
        plan = BuildingPlan.model_validate(raw)
    except ValidationError as err:
        return None, raw if isinstance(raw, dict) else None, _schema_errors(err)
    errors = validate_plan(plan)
    return (None if errors else plan), raw, errors


def _parse_plan(text: str) -> tuple[BuildingPlan | None, dict | None, list[str]]:
    raw, errors = _load(text)
    if errors:
        return None, None, errors
    return _check(tidy(raw) if isinstance(raw, dict) else raw)


def _parse_brief(text: str) -> tuple[BuildingPlan | None, dict | None, list[str]]:
    raw, errors = _load(text)
    if errors:
        return None, None, errors
    try:
        brief = PlanBrief.model_validate(raw)
    except ValidationError as err:
        return None, None, _schema_errors(err)
    return _check(layout_brief(brief))


async def generate_plan(
    client: httpx.AsyncClient,
    settings: Settings,
    prompt: str,
    current: BuildingPlan | None = None,
) -> PlanDraft:
    asked = {} if current else asked_counts(prompt)
    if errors := too_many(asked):
        raise PlanRejected(errors, None, "That's more rooms than one plan here holds")
    model = await pick_model(client, settings)
    notices = not_drawn(prompt)
    # The model revises the ground floor; upper floors (drawn in the app) go back on after.
    upper = current.floors if current else []
    if current and upper:
        current = current.model_copy(update={"floors": []})
    # A plan still in rows (every draft and template) is revised through its brief, so the app
    # redraws the doors: a small model moving rooms in the full plan leaves doors behind.
    found = plan_to_brief(current) if current else None
    kind = "plan" if current and not found else "brief"
    if found:
        brief, same = found
        system, schema, parse = BRIEF_SYSTEM, PlanBrief.model_json_schema(), _parse_brief
        hint = "\n" + BRIEF_HINT
        task = (
            f"Here is the current room brief:\n{brief.model_dump_json()}\n\n"
            f"Change it as asked, keeping everything else the same: {prompt}"
        )
        if not same:
            notices.append("Doors and windows were redrawn for the revised rooms.")
    elif current:
        system, schema, parse, hint = SYSTEM, single_storey_schema(), _parse_plan, ""
        task = (
            f"Here is the current plan:\n{current.model_dump_json(exclude={'floors'})}\n\n"
            f"Change it as asked, keeping everything else the same: {prompt}"
        )
    else:
        system, schema, parse = BRIEF_SYSTEM, PlanBrief.model_json_schema(), _parse_brief
        hint = "\n" + BRIEF_HINT
        need = ", ".join(
            f"{n} {'bathroom' if kind == 'bath' else kind} room(s) of type {kind!r}"
            for kind, n in asked.items()
        )
        task = (
            f"Design this building: {prompt}"
            + (f"\n\nIt must have {need}." if need else "")
            + "\n\nA valid example brief, for the FORMAT only (use the rooms and sizes the "
            f"description asks for, not the example's):\n{json.dumps(EXAMPLE_BRIEF)}"
        )
    messages = [{"role": "system", "content": system}, {"role": "user", "content": task}]
    notes: list[str] = []
    draft: dict | None = None
    errors: list[str] = []
    area = None if current else asked_area(prompt)
    for attempt in range(1, MAX_ATTEMPTS + 1):
        text = await _ask(client, settings, model, messages, schema)
        plan, draft, errors = parse(text)
        if plan and not current and (errors := missing_rooms(plan, asked)):
            plan = None
        if plan and (off := size_errors(plan, area)):
            if attempt < MAX_ATTEMPTS:
                plan, errors = None, off  # back to the model with the numbers
            else:  # the last try: keep the plan, and say how far it is from the size asked
                have = floor_m2(plan) * SQFT_PER_M2
                notices.append(
                    f"You asked for {'at most' if area[1] else 'about'} "
                    f"{area[0] * SQFT_PER_M2:,.0f} sq ft; this draft is {have:,.0f} sq ft."
                )
        if plan:
            if upper:
                plan = plan.model_copy(update={"floors": upper})
                notices.append(
                    "Only the ground floor was revised; the upper floors are as they were."
                )
                if problems := validate_plan(plan):
                    notices.append(f"The upper floors need changes to fit: {problems[0]}.")
            return PlanDraft(plan=plan, model=model, attempts=attempt, notes=notes, notices=notices)
        notes.append(f"Draft {attempt} had {len(errors)} problem(s); asked the model to fix them.")
        messages += [
            {"role": "assistant", "content": text},
            {
                "role": "user",
                "content": "That plan breaks these rules:\n- "
                + "\n- ".join(errors[:15])
                + hint
                + f"\nReturn the whole corrected {kind}.",
            },
        ]
    raise PlanRejected(errors, draft)


# --- Three options (the AI Architect) ---------------------------------------------------------

OPTION_COUNT = 3

OPTIONS_TASK = """Design THREE genuinely different options for this building: {prompt}

Make them differ in how they trade off: for example one compact and economical (smallest
footprint that still fits the rooms), one built around sun and views (living spaces across a
wide south side, large south windows), and one roomier or more flexible (an extra room, a
bigger living area, or a different roof). Each option has:
- `idea`: one short sentence naming the concept, in words only (NO numbers, sizes or prices;
  the app measures those itself);
- `brief`: a full room brief in the format below.
{need}
A valid example brief, for the FORMAT only:
{example}"""


class OptionBrief(BaseModel):
    idea: str
    brief: PlanBrief


class OptionsBrief(BaseModel):
    options: list[OptionBrief]


class PlanOption(BaseModel):
    plan: BuildingPlan
    # The model's one-line concept; None when it slipped numbers in (the app measures those).
    idea: str | None


class PlanOptions(BaseModel):
    options: list[PlanOption]
    model: str
    attempts: int
    notes: list[str]
    notices: list[str] = []  # what was asked but isn't drawn


def size_notices(options: list, prompt: str) -> list[str]:
    """Which options are off the size asked for (they're shown, not hidden)."""
    area = asked_area(prompt)
    off = [i + 1 for i, o in enumerate(options) if size_errors(o.plan, area)]
    if not area or not off:
        return []
    sizes = ", ".join(f"{floor_m2(options[i - 1].plan) * SQFT_PER_M2:,.0f}" for i in off)
    return [
        f"You asked for {'at most' if area[1] else 'about'} {area[0] * SQFT_PER_M2:,.0f} sq ft; "
        f"option{'s' if len(off) > 1 else ''} {', '.join(map(str, off))} "
        f"{'are' if len(off) > 1 else 'is'} {sizes} sq ft."
    ]


def _idea(text: str) -> str | None:
    text = " ".join(text.split())[:160]
    return None if not text or re.search(r"\d", text) else text


def _check_option(raw: object, asked: dict[str, int]) -> tuple[PlanOption | None, list[str]]:
    try:
        opt = OptionBrief.model_validate(raw)
    except ValidationError as err:
        return None, _schema_errors(err)
    plan, _, errors = _check(layout_brief(opt.brief))
    if plan and (errors := missing_rooms(plan, asked)):
        plan = None
    return (PlanOption(plan=plan, idea=_idea(opt.idea)) if plan else None), errors


async def generate_options(
    client: httpx.AsyncClient, settings: Settings, prompt: str
) -> PlanOptions:
    """Three different plans for one description, each laid out and checked like a single
    design. Options that break the rules go back to the model with their errors; the valid
    ones are kept. Fails only when none come through."""
    asked = asked_counts(prompt)
    if errors := too_many(asked):
        raise PlanRejected(errors, None, "That's more rooms than one plan here holds")
    model = await pick_model(client, settings)
    notices = not_drawn(prompt)
    need = ", ".join(
        f"{n} {'bathroom' if kind == 'bath' else kind} room(s) of type {kind!r}"
        for kind, n in asked.items()
    )
    task = OPTIONS_TASK.format(
        prompt=prompt,
        need=f"\nEvery option must have {need}.\n" if need else "",
        example=json.dumps(EXAMPLE_BRIEF),
    )
    messages = [
        {"role": "system", "content": BRIEF_SYSTEM},
        {"role": "user", "content": task},
    ]
    schema = OptionsBrief.model_json_schema()
    kept: list[PlanOption] = []
    notes: list[str] = []
    errors: list[str] = []
    for attempt in range(1, MAX_ATTEMPTS + 1):
        text = await _ask(client, settings, model, messages, schema)
        raw, errors = _load(text)
        options = raw.get("options") if isinstance(raw, dict) else None
        if not isinstance(options, list):
            errors = errors or ["Expected an object with an `options` list"]
            options = []
        problems: list[str] = []
        for i, item in enumerate(options[: OPTION_COUNT - len(kept)]):
            option, errs = _check_option(item, asked)
            if option and any(k.plan == option.plan for k in kept):
                problems.append(f"Option {i + 1} repeats an earlier option; make it different.")
            elif option:
                kept.append(option)
            else:
                problems += [f"Option {i + 1}: {e}" for e in errs[:6]]
        if len(kept) >= OPTION_COUNT:
            return PlanOptions(
                options=kept,
                model=model,
                attempts=attempt,
                notes=notes,
                notices=notices + size_notices(kept, prompt),
            )
        errors = problems or errors
        missing = OPTION_COUNT - len(kept)
        notes.append(
            f"Round {attempt}: {len(kept)} valid option(s) so far; asked for {missing} more."
        )
        messages += [
            {"role": "assistant", "content": text},
            {
                "role": "user",
                "content": (
                    "These options break the rules:\n- " + "\n- ".join(errors[:15]) + "\n"
                    if errors
                    else ""
                )
                + BRIEF_HINT
                + f"\nReturn {missing} corrected option(s), each different from the others, "
                "in the same `options` format.",
            },
        ]
    if kept:
        notes.append(f"Only {len(kept)} of {OPTION_COUNT} options came out valid.")
        return PlanOptions(
            options=kept,
            model=model,
            attempts=MAX_ATTEMPTS,
            notes=notes,
            notices=notices + size_notices(kept, prompt),
        )
    raise PlanRejected(errors, None)
