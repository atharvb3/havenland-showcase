import type { Block } from "../api/types";
import { pathLand, type LandEdit } from "../terrain/edits";
import { septicParts } from "./septic";
import { buildingFootprint, corners as footprintCorners } from "./setbacks";

/**
 * The trenches a building needs, as straight runs from its nearest wall: water from the well,
 * the sewer to the septic tank, and power from the nearest mapped local line or pole. Each is
 * checked against the drives it would cross (a sleeve under the drive). A real run bends round
 * things; this is the shortest, for planning and cost.
 */

type Pt = [number, number];

export interface Trench {
  kind: "water" | "sewer" | "power";
  building: string;
  lengthM: number;
  from: Pt;
  to: Pt;
  /** Drives the straight run crosses. */
  crossesDrives: number;
}

export interface PowerNear {
  /** Local lines and poles (OpenStreetMap), and transmission lines, in the land frame. */
  local: Pt[][];
  poles: Pt[];
  transmission: { kv: number | null; points: Pt[] }[];
}

function nearestOnSegment(p: Pt, a: Pt, b: Pt): Pt {
  const dx = b[0] - a[0];
  const dz = b[1] - a[1];
  const t = Math.max(
    0,
    Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / (dx * dx + dz * dz || 1)),
  );
  return [a[0] + dx * t, a[1] + dz * t];
}

/** The closest pair of points between a footprint's outline and a set of lines and points. */
function closest(ring: Pt[], lines: Pt[][], points: Pt[]): { d: number; from: Pt; to: Pt } | null {
  let best: { d: number; from: Pt; to: Pt } | null = null;
  const consider = (from: Pt, to: Pt) => {
    const d = Math.hypot(to[0] - from[0], to[1] - from[1]);
    if (!best || d < best.d) best = { d, from, to };
  };
  const edges = ring.map((p, i) => [p, ring[(i + 1) % ring.length]] as [Pt, Pt]);
  for (const t of points) for (const [a, b] of edges) consider(nearestOnSegment(t, a, b), t);
  for (const line of lines)
    for (let i = 0; i + 1 < line.length; i++) {
      for (const c of ring) consider(c, nearestOnSegment(c, line[i], line[i + 1]));
      for (const [a, b] of edges) for (const q of [line[i], line[i + 1]]) consider(nearestOnSegment(q, a, b), q);
    }
  return best;
} // prettier-ignore

/** Whether segments ab and cd cross. */
function crosses(a: Pt, b: Pt, c: Pt, d: Pt) {
  const side = (p: Pt, q: Pt, r: Pt) =>
    (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
  return side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0;
}

function drivesCrossed(from: Pt, to: Pt, edits: LandEdit[]) {
  let n = 0;
  for (const e of edits) {
    if (e.type !== "drive") continue;
    const pts = pathLand(e.shape);
    if (pts.some((p, i) => i + 1 < pts.length && crosses(from, to, p, pts[i + 1]))) n++;
  }
  return n;
}

export function trenches(blocks: Block[], edits: LandEdit[], power: PowerNear | null): Trench[] {
  const homes = blocks.filter((b) => b.plan && !b.existing && b.plan.rooms.some((r) => r.type !== "garage" && r.type !== "greenhouse"));
  const wells: Pt[] = blocks.filter((b) => b.type === "well").map((b) => [b.position[0], b.position[2]]);
  const tanks: Pt[] = blocks.filter((b) => b.type === "septic").map((b) => { const t = septicParts(b.position[0], b.position[2], b.rotation_y).tank; return [t.x, t.z]; });
  const out: Trench[] = [];
  for (const b of homes) {
    const ring = footprintCorners(buildingFootprint(b));
    const name = b.plan!.name;
    const add = (kind: Trench["kind"], c: { d: number; from: Pt; to: Pt } | null) => {
      if (c) out.push({ kind, building: name, lengthM: c.d, from: c.from, to: c.to, crossesDrives: drivesCrossed(c.from, c.to, edits) });
    };
    if (wells.length) add("water", closest(ring, [], wells));
    if (tanks.length) add("sewer", closest(ring, [], tanks));
    if (power && (power.local.length || power.poles.length)) add("power", closest(ring, power.local, power.poles));
  }
  return out;
} // prettier-ignore

/** The nearest transmission line to a building, m, and its voltage. */
export function nearestTransmission(b: Block, power: PowerNear) {
  const ring = footprintCorners(buildingFootprint(b));
  let best: { d: number; kv: number | null } | null = null;
  for (const t of power.transmission) {
    const c = closest(ring, [t.points], []);
    if (c && (!best || c.d < best.d)) best = { d: c.d, kv: t.kv };
  }
  return best;
}
