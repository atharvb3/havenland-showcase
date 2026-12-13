import {
  deriveWalls,
  floorName,
  grossFloorArea,
  levelPlans,
  netRoomArea,
  type BuildingPlan,
  type Opening,
} from "./plan";
import { takeoff, type Takeoff } from "./takeoff";

/**
 * Remodel mode: the building as it stands (the baseline, kept when the remodel started) against
 * the proposed plan. A remodel is priced on what changes, so this lists the change: walls taken
 * out and put in, rooms added, removed and changed, doors and windows, floors, and the takeoff
 * difference. Everything is measured off the two plans.
 */

export interface WallRun {
  level: number;
  orient: "h" | "v";
  at: number;
  from: number;
  to: number;
  exterior: boolean;
}

export interface RoomChange {
  storey: string;
  name: string;
  what: string;
}

export interface OpeningChange {
  storey: string;
  kind: Opening["type"];
  room: string;
  what: "added" | "removed" | "resized" | "moved";
}

export interface RemodelDiff {
  wallsRemoved: WallRun[];
  wallsAdded: WallRun[];
  /** Lengths, metres, interior and exterior. */
  removedM: { interior: number; exterior: number };
  addedM: { interior: number; exterior: number };
  rooms: RoomChange[];
  openings: OpeningChange[];
  storeysAdded: number;
  grossDeltaM2: number;
  netDeltaM2: number;
  /** Proposed minus baseline, for each takeoff quantity. */
  takeoff: Omit<Takeoff, "costUsd">;
  /** Nothing changed. */
  same: boolean;
}

type Interval = [number, number];

/** a minus b, for sorted, merged interval lists. */
function subtract(a: Interval[], b: Interval[]): Interval[] {
  const out: Interval[] = [];
  for (const [s, e] of a) {
    let cur = s;
    for (const [bs, be] of b) {
      if (be <= cur || bs >= e) continue;
      if (bs > cur) out.push([cur, Math.min(bs, e)]);
      cur = Math.max(cur, be);
      if (cur >= e) break;
    }
    if (cur < e) out.push([cur, e]);
  }
  return out.filter(([s, e]) => e - s > 0.05);
}

/** A floor's walls as merged intervals on each wall line ("h:2.500"). */
function wallLines(plan: BuildingPlan | null) {
  const lines = new Map<
    string,
    { orient: "h" | "v"; at: number; ext: boolean; spans: Interval[] }
  >();
  if (!plan) return lines;
  for (const w of deriveWalls(plan)) {
    const key = `${w.orient}:${w.at.toFixed(3)}`;
    const line = lines.get(key) ?? { orient: w.orient, at: w.at, ext: w.exterior, spans: [] };
    line.spans.push([w.from, w.to]);
    line.ext ||= w.exterior;
    lines.set(key, line);
  }
  for (const line of lines.values()) {
    line.spans.sort((p, q) => p[0] - q[0]);
    const merged: Interval[] = [];
    for (const [s, e] of line.spans) {
      const last = merged[merged.length - 1];
      if (last && s <= last[1] + 0.01) last[1] = Math.max(last[1], e);
      else merged.push([s, e]);
    }
    line.spans = merged;
  }
  return lines;
}

function wallDiff(before: BuildingPlan | null, after: BuildingPlan | null, level: number) {
  const a = wallLines(before);
  const b = wallLines(after);
  const runs = (from: typeof a, minus: typeof a): WallRun[] =>
    [...from.entries()].flatMap(([key, line]) =>
      subtract(line.spans, minus.get(key)?.spans ?? []).map(([s, e]) => ({
        level,
        orient: line.orient,
        at: line.at,
        from: s,
        to: e,
        exterior: line.ext,
      })),
    );
  return { removed: runs(a, b), added: runs(b, a) };
}

const same = (x: number, y: number) => Math.abs(x - y) < 0.01;

export function remodelDiff(baseline: BuildingPlan, proposed: BuildingPlan): RemodelDiff {
  const before = levelPlans(baseline);
  const after = levelPlans(proposed);
  const levels = Math.max(before.length, after.length);
  const wallsRemoved: WallRun[] = [];
  const wallsAdded: WallRun[] = [];
  const rooms: RoomChange[] = [];
  const openings: OpeningChange[] = [];
  for (let k = 0; k < levels; k++) {
    const b = before[k] ?? null;
    const a = after[k] ?? null;
    const storey = floorName(k);
    const w = wallDiff(b, a, k);
    wallsRemoved.push(...w.removed);
    wallsAdded.push(...w.added);
    const bRooms = new Map((b?.rooms ?? []).map((r) => [r.id, r]));
    const aRooms = new Map((a?.rooms ?? []).map((r) => [r.id, r]));
    for (const r of aRooms.values()) {
      const old = bRooms.get(r.id);
      if (!old) rooms.push({ storey, name: r.name, what: `new, ${r.w} × ${r.d} m` });
      else {
        const what: string[] = [];
        if (old.type !== r.type) what.push(`${old.type} → ${r.type}`);
        if (!same(old.w, r.w) || !same(old.d, r.d))
          what.push(`${old.w} × ${old.d} → ${r.w} × ${r.d} m`);
        if (old.name !== r.name) what.push(`was “${old.name}”`);
        if (what.length) rooms.push({ storey, name: r.name, what: what.join(", ") });
      }
    }
    for (const r of bRooms.values()) {
      if (!aRooms.has(r.id)) rooms.push({ storey, name: r.name, what: "taken out" });
    }
    const roomName = (id: string) => aRooms.get(id)?.name ?? bRooms.get(id)?.name ?? id;
    const bOpen = new Map((b?.openings ?? []).map((o) => [o.id, o]));
    const aOpen = new Map((a?.openings ?? []).map((o) => [o.id, o]));
    for (const o of aOpen.values()) {
      const old = bOpen.get(o.id);
      if (!old) openings.push({ storey, kind: o.type, room: roomName(o.room), what: "added" });
      else if (!same(old.width, o.width) || !same(old.height, o.height) || old.type !== o.type)
        openings.push({ storey, kind: o.type, room: roomName(o.room), what: "resized" });
      else if (old.side !== o.side || !same(old.offset, o.offset) || old.room !== o.room) {
        // A room edit re-anchors openings without moving them; only count real moves.
        const at = (p: BuildingPlan, x: Opening) => {
          const r = p.rooms.find((q) => q.id === x.room);
          if (!r) return null;
          const along = x.side === "n" || x.side === "s" ? r.x + x.offset : r.y + x.offset;
          const line = { n: r.y, s: r.y + r.d, w: r.x, e: r.x + r.w }[x.side];
          return `${x.side === "n" || x.side === "s" ? "h" : "v"}${line.toFixed(2)}@${along.toFixed(2)}`;
        };
        if (b && a && at(b, old) !== at(a, o))
          openings.push({ storey, kind: o.type, room: roomName(o.room), what: "moved" });
      }
    }
    for (const o of bOpen.values()) {
      if (!aOpen.has(o.id))
        openings.push({ storey, kind: o.type, room: roomName(o.room), what: "removed" });
    }
  }
  const len = (runs: WallRun[], ext: boolean) =>
    runs.filter((r) => r.exterior === ext).reduce((s, r) => s + r.to - r.from, 0);
  const net = (p: BuildingPlan) =>
    levelPlans(p).reduce((s, v) => s + v.rooms.reduce((t, r) => t + netRoomArea(v, r), 0), 0);
  const tb = takeoff(baseline);
  const ta = takeoff(proposed);
  const delta = Object.fromEntries(
    (Object.keys(ta) as (keyof Takeoff)[])
      .filter((k) => k !== "costUsd")
      .map((k) => [k, (ta[k] as number) - (tb[k] as number)]),
  ) as Omit<Takeoff, "costUsd">;
  const storeysAdded = after.length - before.length;
  return {
    wallsRemoved,
    wallsAdded,
    removedM: { interior: len(wallsRemoved, false), exterior: len(wallsRemoved, true) },
    addedM: { interior: len(wallsAdded, false), exterior: len(wallsAdded, true) },
    rooms,
    openings,
    storeysAdded,
    grossDeltaM2: grossFloorArea(proposed) - grossFloorArea(baseline),
    netDeltaM2: net(proposed) - net(baseline),
    takeoff: delta,
    same:
      !wallsRemoved.length &&
      !wallsAdded.length &&
      !rooms.length &&
      !openings.length &&
      storeysAdded === 0 &&
      JSON.stringify(baseline.materials) === JSON.stringify(proposed.materials) &&
      JSON.stringify(baseline.roof) === JSON.stringify(proposed.roof),
  };
}
