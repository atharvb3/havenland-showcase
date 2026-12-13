"""Turn a short room brief into an exact building plan (Phase 7 AI drafting).

Small local models can't reliably write coordinates that tile a rectangle, or put each door on
a wall two rooms really share. So for new designs the model only writes a brief: the footprint,
then rows of rooms from north to south with rough sizes. This module does the geometry:

- rows and the rooms in each row are scaled to fill the footprint exactly (edges snapped to
  5 cm), so the rooms always tile it;
- doors: a side-hinged front door on the main room's outside wall (south first), then each
  room gets a door to a neighbour it shares at least 1.1 m of wall with, reached through
  shared rooms first so
  bedrooms don't open off bathrooms; a room with no such neighbour gets its own outside door;
- windows on outside walls, kept clear of doors (a small high window for baths).

The result still goes through validate_plan; anything it can't fix is reported to the model.
"""

import math
import re

from pydantic import BaseModel, Field

from app.plans import (
    EPS,
    GARAGE_DOOR_HEIGHT,
    GARAGE_DOOR_WIDTHS,
    STOCK_DOOR_HEIGHT,
    STOCK_DOOR_WIDTHS,
    BuildingPlan,
    Materials,
    Roof,
    RoomType,
)

SNAP = 0.05
MARGIN = 0.1  # openings keep this far from the ends of their wall
# US stock sizes: 3'-0" doors, 2'-8" bath doors, 6'-0" sliding glass doors.
DOOR_W, BATH_DOOR_W = STOCK_DOOR_WIDTHS["door"][2], STOCK_DOOR_WIDTHS["door"][1]
GLASS_DOOR_W = STOCK_DOOR_WIDTHS["glass_door"][1]
MIN_SHARED = DOOR_W + 2 * MARGIN + 0.1  # 1.1 m of shared wall for an inside door

PUBLIC = {"living", "kitchen", "dining", "hall", "commons", "workshop", "greenhouse", "utility"}
ENTRY_RANK = ["living", "commons", "hall", "workshop", "kitchen", "dining", "greenhouse"]
NO_WINDOWS = {"hall", "storage", "greenhouse"}
BIG_WINDOWS = {"living", "commons", "dining", "kitchen"}


class BriefRoom(BaseModel):
    name: str = Field(min_length=1, max_length=60)
    type: RoomType
    width: float = Field(gt=0, description="East-west size in metres; scaled to fill the row")


class BriefRow(BaseModel):
    depth: float = Field(gt=0, description="North-south size in metres; scaled to fill")
    rooms: list[BriefRoom] = Field(min_length=1, description="West to east")


class PlanBrief(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    width: float = Field(description="Footprint east-west, metres")
    depth: float = Field(description="Footprint north-south, metres")
    wall_height: float
    rows: list[BriefRow] = Field(min_length=1, description="North to south")
    large_south_windows: bool = False
    roof: Roof
    materials: Materials


def _snap(v: float) -> float:
    return round(round(v / SNAP) * SNAP, 3)


def _edges(sizes: list[float], total: float) -> list[float]:
    """Cumulative edges that split `total` in proportion to `sizes`, snapped, ending at total."""
    whole = sum(sizes)
    edges, acc = [0.0], 0.0
    for s in sizes[:-1]:
        acc += s
        edges.append(_snap(total * acc / whole))
    edges.append(total)
    return edges


def _ids(rooms: list[BriefRoom]) -> list[str]:
    seen: dict[str, int] = {}
    out = []
    for r in rooms:
        base = re.sub(r"[^a-z0-9]+", "", r.type.lower()) or "room"
        seen[base] = seen.get(base, 0) + 1
        out.append(base if seen[base] == 1 else f"{base}{seen[base]}")
    return out


def _side_line(r: dict, side: str) -> tuple[str, float, float, float]:
    """(orientation, line position, from, to) of a room side."""
    if side == "n":
        return "h", r["y"], r["x"], r["x"] + r["w"]
    if side == "s":
        return "h", r["y"] + r["d"], r["x"], r["x"] + r["w"]
    if side == "w":
        return "v", r["x"], r["y"], r["y"] + r["d"]
    return "v", r["x"] + r["w"], r["y"], r["y"] + r["d"]


OPPOSITE = {"n": "s", "s": "n", "e": "w", "w": "e"}


def _shared(a: dict, b: dict) -> tuple[str, float, float] | None:
    """The wall a shares with b, as (a's side, from, to) along that side, if any."""
    for side in "nsew":
        o1, at1, f1, t1 = _side_line(a, side)
        o2, at2, f2, t2 = _side_line(b, OPPOSITE[side])
        if o1 == o2 and abs(at1 - at2) < 1e-6:
            lo, hi = max(f1, f2), min(t1, t2)
            if hi - lo > 0:
                return side, lo, hi
    return None


def _exterior_sides(r: dict, width: float, depth: float) -> list[str]:
    out = []
    for side in "nsew":
        orient, at, _, _ = _side_line(r, side)
        edge = depth if orient == "h" else width
        if abs(at) < 1e-6 or abs(at - edge) < 1e-6:
            out.append(side)
    return out


def _side_len(r: dict, side: str) -> float:
    return r["w"] if side in ("n", "s") else r["d"]


def _opening(oid, kind, room, side, offset, width, height, sill) -> dict:
    return {
        "id": oid,
        "type": kind,
        "room": room,
        "side": side,
        "offset": round(offset, 3),
        "width": round(width, 3),
        "height": round(height, 3),
        "sill": round(sill, 3),
    }


def _floor(v: float) -> float:
    return round(math.floor(v / SNAP + 1e-6) * SNAP, 3)


def _centred(lo: float, hi: float, width: float) -> float:
    """Start that centres `width` in [lo, hi], on the 5 cm grid when it still fits."""
    start = _snap(lo + (hi - lo - width) / 2)
    if start < lo - 1e-9 or start + width > hi + 1e-9:
        return round(lo + (hi - lo - width) / 2, 3)
    return start


def layout_brief(brief: PlanBrief) -> dict:
    """The brief as a raw plan dict (BuildingPlan fields). Validate it before use."""
    width, depth = _snap(brief.width), _snap(brief.depth)
    wall_h = min(max(brief.wall_height, 2.4), 4.5)

    rooms: list[dict] = []
    all_brief_rooms = [r for row in brief.rows for r in row.rooms]
    ids = iter(_ids(all_brief_rooms))
    y_edges = _edges([row.depth for row in brief.rows], depth)
    for i, row in enumerate(brief.rows):
        x_edges = _edges([r.width for r in row.rooms], width)
        for j, r in enumerate(row.rooms):
            rooms.append(
                {
                    "id": next(ids),
                    "name": r.name,
                    "type": r.type,
                    "x": x_edges[j],
                    "y": y_edges[i],
                    "w": round(x_edges[j + 1] - x_edges[j], 3),
                    "d": round(y_edges[i + 1] - y_edges[i], 3),
                }
            )
    openings: list[dict] = []
    busy: dict[tuple[str, str], list[tuple[float, float]]] = {}  # (room, side) → door spans

    def add_door(room: dict, side: str, lo: float, hi: float, kind="door", width_=None):
        w = width_ or (BATH_DOOR_W if room["type"] == "bath" else DOOR_W)
        start = _side_line(room, side)[2]
        offset = _centred(lo - start + MARGIN, hi - start - MARGIN, w)
        h = GARAGE_DOOR_HEIGHT if kind == "garage_door" else STOCK_DOOR_HEIGHT
        openings.append(_opening(f"d{len(openings)}", kind, room["id"], side, offset, w, h, 0))
        busy.setdefault((room["id"], side), []).append((offset, offset + w))

    def outside_door(room: dict, front: bool = False) -> bool:
        sides = _exterior_sides(room, width, depth)
        for side in sorted(sides, key="sewn".index):
            length = _side_len(room, side)
            start = _side_line(room, side)[2]
            # The front door is side-hinged (IRC R311.2 wants one such way out); other outside
            # doors from living spaces can be sliding glass.
            glass = (
                not front
                and room["type"] in ("living", "commons", "dining")
                and length >= 2.0 + 2 * MARGIN
            )
            kind, w = ("glass_door", GLASS_DOOR_W) if glass else ("door", DOOR_W)
            if length >= w + 2 * MARGIN:
                add_door(room, side, start, start + length, kind, w)
                return True
        return False

    # Front door: the most "public" room with an outside wall, biggest first.
    def entry_key(r: dict):
        rank = ENTRY_RANK.index(r["type"]) if r["type"] in ENTRY_RANK else len(ENTRY_RANK)
        return rank, -r["w"] * r["d"]

    candidates = sorted((r for r in rooms if _exterior_sides(r, width, depth)), key=entry_key)
    reached: set[str] = set()
    for r in candidates:
        if outside_door(r, front=True):
            reached.add(r["id"])
            break

    # Connect every other room to a reached neighbour, through shared rooms first.
    while len(reached) < len(rooms):
        grew = False
        for public_only in (True, False):
            # In plan order, not the set's (which changes with each process's string hashing):
            # the same brief always gets the same doors.
            for parent in [r for r in rooms if r["id"] in reached]:
                if public_only and parent["type"] not in PUBLIC:
                    continue
                for child in rooms:
                    if child["id"] in reached:
                        continue
                    wall = _shared(child, parent)
                    if wall and wall[2] - wall[1] >= MIN_SHARED:
                        add_door(child, *wall)
                        reached.add(child["id"])
                        grew = True
            if grew:
                break
        if grew:
            continue
        # Nothing inside connects: the first stranded room with an outside wall gets a door.
        opened = next((r for r in rooms if r["id"] not in reached and outside_door(r)), None)
        if not opened:
            break  # validate_plan will report the rooms nobody can reach
        reached.add(opened["id"])

    # A garage gets an overhead door on its longest outside wall: 16 ft (two cars) where it
    # fits, else 9 or 8 ft.
    for r in rooms:
        if r["type"] != "garage":
            continue
        sides = sorted(_exterior_sides(r, width, depth), key=lambda sd: -_side_len(r, sd))
        for side in sides:
            length = _side_len(r, side)
            fits = [w for w in sorted(GARAGE_DOOR_WIDTHS, reverse=True) if w + 2 * MARGIN <= length]
            if fits and not busy.get((r["id"], side)):
                start = _side_line(r, side)[2]
                add_door(r, side, start, start + length, "garage_door", fits[0])
                break

    # Windows on outside walls, in the longest stretch clear of doors.
    for r in rooms:
        if r["type"] in NO_WINDOWS:
            continue
        sides = sorted(_exterior_sides(r, width, depth), key="sewn".index)
        for side in sides[: 1 if r["type"] == "bath" else 2]:
            length = _side_len(r, side)
            free, cursor = [], MARGIN
            for lo, hi in sorted(busy.get((r["id"], side), [])):
                free.append((cursor, lo - 0.15))
                cursor = hi + 0.15
            free.append((cursor, length - MARGIN))
            lo, hi = max(free, key=lambda span: span[1] - span[0])
            room_for = hi - lo
            if r["type"] == "bath":
                want, height, sill = 0.7, 0.6, 1.5
            elif side == "s" and brief.large_south_windows and r["type"] != "storage":
                want, sill = 3.0, 0.5
                height = min(1.8, wall_h - 0.1 - sill)
            else:
                want = 1.6 if r["type"] in BIG_WINDOWS else 1.2
                height, sill = 1.3, 0.9
            w = _floor(min(want, room_for))
            if w < 0.6:
                continue
            offset = _centred(lo, hi, w)
            openings.append(
                _opening(f"w{len(openings)}", "window", r["id"], side, offset, w, height, sill)
            )

    return {
        "version": 1,
        "name": brief.name,
        "width": width,
        "depth": depth,
        "wall_height": round(wall_h, 2),
        "rooms": rooms,
        "openings": openings,
        "roof": brief.roof.model_dump(),
        "materials": brief.materials.model_dump(),
    }


def _opening_key(o: dict, index: dict[str, int]) -> tuple:
    """An opening without its ids, its room named by position: what a person would notice."""
    return (
        index.get(o["room"]),
        o["type"],
        o["side"],
        *(round(o[k], 2) for k in ("offset", "width", "height", "sill")),
        o.get("hinge") or "start",
    )


def plan_to_brief(plan: BuildingPlan) -> tuple[PlanBrief, bool] | None:
    """The brief a plan's rooms still follow: full-width rows from north to south, rooms west to
    east (every AI draft and template is laid out this way). Also says whether its doors and
    windows are the ones layout_brief would draw; False means someone placed them by hand, and a
    revision through the brief redraws them. None when the rooms don't form such rows."""
    left = sorted(plan.rooms, key=lambda r: (r.y, r.x))
    rows: list[BriefRow] = []
    order: list[str] = []
    y = 0.0
    while left:
        band = [r for r in left if abs(r.y - y) < EPS]
        if not band or any(abs(r.d - band[0].d) >= EPS for r in band):
            return None
        x = 0.0
        for r in band:
            if abs(r.x - x) >= EPS:
                return None
            x = r.x + r.w
        if abs(x - plan.width) >= EPS:
            return None
        rows.append(
            BriefRow(
                depth=band[0].d,
                rooms=[BriefRoom(name=r.name, type=r.type, width=r.w) for r in band],
            )
        )
        order += [r.id for r in band]
        left = [r for r in left if r.id not in order]
        y += band[0].d
    if abs(y - plan.depth) >= EPS:
        return None
    index = {rid: i for i, rid in enumerate(order)}
    have = sorted(_opening_key(o.model_dump(), index) for o in plan.openings)
    best: tuple[PlanBrief, bool] | None = None
    for south in (False, True):
        brief = PlanBrief(
            name=plan.name,
            width=plan.width,
            depth=plan.depth,
            wall_height=plan.wall_height,
            rows=rows,
            large_south_windows=south,
            roof=plan.roof,
            materials=plan.materials,
        )
        drawn = layout_brief(brief)
        drawn_index = {r["id"]: i for i, r in enumerate(drawn["rooms"])}
        same = sorted(_opening_key(o, drawn_index) for o in drawn["openings"]) == have
        if same or best is None:
            best = (brief, same)
        if same:
            break
    return best
