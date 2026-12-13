import { distanceTo, type Footprint } from "./defensible";
import { between, corners, insideRing, samplePoints, toRing } from "./setbacks";
import type { SoilPatch } from "./septicSiting";
import { BARN, GARDEN_PLOT } from "./sizes";
import { flowAccumulation } from "../terrain/flow";
import { sunTester, type SunScene } from "../terrain/sunhours";

/**
 * Homestead siting: where a house, barn, garden, solar row or well could go on the land, and the
 * best three spots with the reasons. Every grid point (every few metres) is tried as the
 * block's centre, at the turns that kind allows. A spot is out when any part of the footprint
 * is off the buildable map (off the parcel, in the setback strip, floodplain, a wetland or too
 * steep), when it's too close to a building, a drain field or (for a well) a septic tank, or
 * when a drainage line runs through it. The rest are scored part by part, each from its own
 * data and shown separately; each kind has its own parts (KINDS):
 *
 * - ground: how far the ground falls across the footprint;
 * - sun: hours of direct sun at the centre on the kind's day (the shortest day for a house,
 *   the equinox for a garden and solar), past the hills, the mapped trees and the buildings;
 * - drive: the straight distance to the nearest mapped road;
 * - trees: the mapped trees the footprint would clear, and those within 30 ft;
 * - soil: NRCS's rating for dwellings without basements, or for a garden its farmland class;
 * - septic: whether a house stands above the drain field (gravity), or a well above it;
 * - well, house, water: the run to the nearest well, the house, or any water (well, tank);
 * - low ground: how much land drains through a well's spot (surface water pools there);
 * - haul (a prefab): the steepest grade on the straight line in from the nearest mapped road,
 *   and its length: a delivery truck or toter has to climb it (the route is the dealer's call).
 *
 * A part whose data is missing is left out of the score and named as unknown; nothing is
 * assumed. The weights and distances are Havenland's, and the key says so.
 */

const FT = 0.3048;
/** The least gap from a building to any other building or a drain field. */
export const BUILDING_GAP_M = 10 * FT;
/** A drainage line: at least this much ground drains through the cell (as the flow map's first class). */
export const DRAIN_M2 = 2_000;
/** Kept this far from a mapped road's centre line: half a two-lane road (12 ft lanes) and
 * 10 ft beyond. Roads' widths aren't mapped, so this is Havenland's allowance. */
export const ROAD_CLEAR_M = 12 * 0.3048 + 10 * 0.3048;
/** Trees within this of the footprint count as "near" (fire zone 1). */
export const NEAR_TREES_M = 30 * FT;
/** The best spots are kept at least this far apart. */
export const SPOT_GAP_M = 25;
/** Roughly one candidate centre every so many metres. */
const CANDIDATE_M = 6;

export const OUT_CLASSES = [
  { id: "candidate", label: "Could go here (darker is better)", color: null },
  { id: "outside", label: "Not assessed", color: null },
  { id: "setback", label: "Setback strip, floodplain, wetland or too steep", color: "#33414a" },
  {
    id: "building",
    label: "Too close to a building, drain field or septic tank",
    color: "#7a5195",
  },
  { id: "drainage", label: "A drainage line runs through", color: "#3d9bff" },
  { id: "road", label: "On or beside a mapped road", color: "#8a6a4a" },
] as const;
export type OutClassId = (typeof OUT_CLASSES)[number]["id"];

export type PartId =
  "ground" | "sun" | "drive" | "trees" | "soil" | "septic" | "water" | "house" | "low" | "haul";

export type SiteKind = "house" | "prefab" | "barn" | "garden" | "solar_row" | "well";

interface KindSpec {
  label: string;
  /** Scored parts, in the order shown, with weights. */
  parts: { id: PartId; label: string; weight: number }[];
  /** Turns tried: east–west and north–south (and along the contours), or facing south only. */
  turns: "contour" | "square" | "south";
  /** The ground part: full at `good` m of fall across the footprint, nil at `bad`. */
  fall: [number, number];
  /** Least gaps (m) to buildings, drain fields, septic tanks and the house. */
  gap: { buildings: number; fields: number; tanks: number; house: number };
  /** The day the sun part is for (the caller supplies its suns). */
  sunDay: "dec" | "equinox" | null;
  /** The near-the-house part: full within `good` m, nil beyond `bad`. */
  house?: [number, number];
  /** The size to site, when it's fixed (a house or building brings its own). */
  size?: { halfW: number; halfD: number };
}

export const KINDS: Record<SiteKind, KindSpec> = {
  house: {
    label: "House",
    parts: [
      { id: "ground", label: "Level ground", weight: 3 },
      { id: "sun", label: "Winter sun", weight: 3 },
      { id: "drive", label: "Short drive", weight: 2 },
      { id: "trees", label: "Few trees to clear", weight: 1 },
      { id: "soil", label: "Soil for a dwelling", weight: 1 },
      { id: "septic", label: "Above the drain field", weight: 1 },
      { id: "water", label: "Near the well", weight: 1 },
    ],
    turns: "contour",
    fall: [0.3, 2.0],
    gap: { buildings: BUILDING_GAP_M, fields: BUILDING_GAP_M, tanks: 0, house: 0 },
    sunDay: "dec",
  },
  prefab: {
    label: "Prefab or manufactured home",
    parts: [
      { id: "ground", label: "Level pad", weight: 3 },
      { id: "haul", label: "Delivery in from the road", weight: 3 },
      { id: "sun", label: "Winter sun", weight: 1 },
      { id: "trees", label: "Few trees to clear", weight: 1 },
      { id: "soil", label: "Soil for a dwelling", weight: 1 },
      { id: "septic", label: "Above the drain field", weight: 1 },
    ],
    turns: "contour",
    // Set on piers or a slab: a pad near level, so less fall is tolerated than for a house.
    fall: [0.2, 1.2],
    gap: { buildings: BUILDING_GAP_M, fields: BUILDING_GAP_M, tanks: 0, house: 0 },
    sunDay: "dec",
  },
  barn: {
    label: "Barn",
    parts: [
      { id: "ground", label: "Level ground", weight: 3 },
      { id: "drive", label: "Truck access", weight: 2 },
      { id: "house", label: "Near the house", weight: 2 },
      { id: "trees", label: "Few trees to clear", weight: 1 },
      { id: "soil", label: "Soil for a building", weight: 1 },
    ],
    turns: "contour",
    fall: [0.3, 1.5],
    // NFPA Firewise: outbuildings out of the house's 30 ft zone.
    gap: { buildings: BUILDING_GAP_M, fields: BUILDING_GAP_M, tanks: 0, house: 30 * FT },
    sunDay: null,
    house: [20, 250],
    size: { halfW: BARN.width / 2, halfD: BARN.depth / 2 },
  },
  garden: {
    label: "Garden",
    parts: [
      { id: "sun", label: "Sun at the equinox", weight: 3 },
      { id: "soil", label: "Farmland soil", weight: 2 },
      { id: "water", label: "Near water", weight: 2 },
      { id: "house", label: "Near the house", weight: 2 },
      { id: "ground", label: "Gentle ground", weight: 1 },
      { id: "trees", label: "Few trees to clear", weight: 1 },
    ],
    turns: "square",
    fall: [0.5, 2.0],
    // Not over the drain field: vegetables there are a health risk and roots clog the trenches.
    gap: { buildings: BUILDING_GAP_M, fields: BUILDING_GAP_M, tanks: 0, house: 0 },
    sunDay: "equinox",
    house: [15, 150],
    size: { halfW: GARDEN_PLOT.width / 2, halfD: GARDEN_PLOT.depth / 2 },
  },
  solar_row: {
    label: "Solar row",
    parts: [
      { id: "sun", label: "Sun at the equinox", weight: 4 },
      { id: "house", label: "Short wire run", weight: 2 },
      { id: "ground", label: "Gentle ground", weight: 1 },
      { id: "trees", label: "Few trees to clear", weight: 1 },
    ],
    turns: "south",
    fall: [0.5, 2.0],
    gap: { buildings: BUILDING_GAP_M, fields: BUILDING_GAP_M, tanks: 0, house: 0 },
    sunDay: "equinox",
    house: [15, 150],
    // Ten panels in a row facing south (scene/props.ts solarRow): 11.5 m long, 2.1 m deep.
    size: { halfW: 5.8, halfD: 1.2 },
  },
  well: {
    label: "Well",
    parts: [
      { id: "septic", label: "Uphill of the drain field", weight: 2 },
      { id: "low", label: "Out of low ground", weight: 2 },
      { id: "house", label: "Short pipe run", weight: 2 },
      { id: "drive", label: "Drill-rig access", weight: 1 },
    ],
    turns: "south",
    fall: [0.3, 2.0],
    // Typical state rules of thumb: 100 ft from a drain field, 50 ft from a septic tank.
    gap: { buildings: BUILDING_GAP_M, fields: 100 * FT, tanks: 50 * FT, house: 0 },
    sunDay: null,
    house: [10, 150],
    size: { halfW: 0.75, halfD: 0.75 },
  },
};

/** The house's parts (the default kind), kept for callers that only site houses. */
export const PARTS = KINDS.house.parts;

export interface SitingInput {
  /** What's being sited (default a house). */
  kind?: SiteKind;
  heights: Float32Array;
  n: number;
  r: number;
  /** Parcel ring in the land frame; null to look around the centre instead. */
  boundary: [number, number][] | null;
  center: [number, number];
  /** Per grid cell, 0 where a building may go (from terrain/buildable); null: parcel and setback only. */
  buildable: Uint8Array | null;
  setbackM: number;
  /** The footprint to place: half its width (x, the long side) and depth. Kinds with a fixed
   * size (KINDS[kind].size) use that instead. */
  halfW: number;
  halfD: number;
  /** Buildings already there (placed and existing), septic drain fields and tanks. */
  buildings: Footprint[];
  fields: Footprint[];
  tanks?: Footprint[];
  /** The house the other blocks are sited round; null when there isn't one yet. */
  house?: Footprint | null;
  wells: [number, number][];
  /** Wells, tanks and cisterns: water for a garden. */
  waters?: [number, number][];
  /** Mapped trees [x, z, height, crown radius]; null when the canopy map is missing. */
  trees: [number, number, number, number][] | null;
  /** Road centrelines in the land frame; null when roads are unknown. */
  roads: [number, number][][] | null;
  /** Soil map units: their NRCS dwelling rating, and their farmland class for a garden. */
  soils: (SoilPatch & { farmland?: string | null })[];
  /** The kind's day's suns and what they're tested against; null to skip the sun. */
  sun: SunScene | null;
}
/** The input as it was named when only houses were sited. */
export type HouseSitingInput = SitingInput;

export interface SpotPart {
  /** 0 to 1; null when the part's data is missing. */
  score: number | null;
  /** The measured fact behind it, for the key. */
  text: string;
}

export interface HouseSpot {
  x: number;
  z: number;
  rotY: number;
  /** 0 to 1, over the parts that are known. */
  score: number;
  parts: Partial<Record<PartId, SpotPart>>;
  /** Ground fall across the footprint, m. */
  fallM: number;
  slopePct: number;
}

export interface HouseSiting {
  kind: SiteKind;
  /** Class index into OUT_CLASSES per grid point (row 0 north, column 0 west). */
  cls: Uint8Array;
  /** Score per grid point, NaN where the point isn't a candidate. */
  score: Float32Array;
  n: number;
  cellM: number;
  /** Grid cells between candidate centres. */
  step: number;
  /** The best spots, best first, at least SPOT_GAP_M apart. */
  spots: HouseSpot[];
  /** Parts left out of every score for want of data. */
  unknown: PartId[];
  /** Candidates tried, and how many passed the hard rules. */
  tried: number;
  passed: number;
}

export const NO_PARCEL_RADIUS_M = 150;
const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
const ramp = (v: number, good: number, bad: number) => clamp01(1 - (v - good) / (bad - good));
const m = (v: number) => `${Math.round(v / FT)} ft (${v.toFixed(0)} m)`;

function inRings(rings: [number, number][][], x: number, z: number): boolean {
  let hit = false;
  for (const ring of rings) if (insideRing(ring, x, z)) hit = !hit;
  return hit;
}

function nearestOnRoads(roads: [number, number][][], x: number, z: number): number {
  return nearestRoadPoint(roads, x, z)[2];
}

/** The nearest point on any road [x, z, distance]; distance Infinity when there are none. */
export function nearestRoadPoint(
  roads: [number, number][][],
  x: number,
  z: number,
): [number, number, number] {
  let best: [number, number, number] = [x, z, Infinity];
  for (const road of roads) {
    for (let i = 0; i + 1 < road.length; i++) {
      const [ax, az] = road[i];
      const [bx, bz] = road[i + 1];
      const dx = bx - ax;
      const dz = bz - az;
      const t = Math.max(
        0,
        Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)),
      );
      const d = Math.hypot(x - ax - t * dx, z - az - t * dz);
      if (d < best[2]) best = [ax + t * dx, az + t * dz, d];
    }
  }
  return best;
}

/** HAUL_STEP_M: the run over which a grade is measured on the way in (a truck's length). */
export const HAUL_STEP_M = 10;

/**
 * The steepest grade (%) over any HAUL_STEP_M of the straight line from (ax, az) to (bx, bz),
 * on the ground `at` gives; null when less than one step of it is on the land grid.
 */
export function steepestOnLine(
  at: (x: number, z: number) => number | null,
  ax: number,
  az: number,
  bx: number,
  bz: number,
): number | null {
  const len = Math.hypot(bx - ax, bz - az);
  const steps = Math.floor(len / HAUL_STEP_M);
  let worst: number | null = null;
  let prev = at(bx, bz);
  for (let i = 1; i <= steps; i++) {
    const t = 1 - (i * HAUL_STEP_M) / len;
    const y = at(ax + (bx - ax) * t, az + (bz - az) * t);
    if (prev != null && y != null) {
      const g = (Math.abs(y - prev) / HAUL_STEP_M) * 100;
      worst = worst == null ? g : Math.max(worst, g);
    }
    prev = y;
  }
  return worst;
}

/** NRCS farmland classes, best first, as a 0–1 score. */
function farmlandScore(cls: string): number {
  const c = cls.toLowerCase();
  if (c.startsWith("all areas are prime")) return 1;
  if (c.startsWith("prime farmland if")) return 0.8;
  if (c.includes("statewide importance")) return 0.65;
  if (c.includes("local importance") || c.includes("unique")) return 0.5;
  if (c.startsWith("not prime")) return 0.25;
  return 0.4;
}

export function houseSiting(input: SitingInput): HouseSiting {
  const kind = input.kind ?? "house";
  const spec = KINDS[kind];
  const { heights, n, r, boundary, center, buildable } = input;
  const halfW = spec.size?.halfW ?? input.halfW;
  const halfD = spec.size?.halfD ?? input.halfD;
  const cell = (2 * r) / (n - 1);
  const step = Math.max(1, Math.round(CANDIDATE_M / cell));
  const cls = new Uint8Array(n * n);
  const score = new Float32Array(n * n).fill(NaN);
  const index = (id: OutClassId) => OUT_CLASSES.findIndex((c) => c.id === id);
  const h = (row: number, col: number) => heights[row * n + col];
  const hAt = (x: number, z: number): number | null => {
    const gx = (x + r) / cell;
    const gz = (z + r) / cell;
    if (gx < 0 || gz < 0 || gx > n - 1 || gz > n - 1) return null;
    const c0 = Math.min(Math.floor(gx), n - 2);
    const r0 = Math.min(Math.floor(gz), n - 2);
    const tx = gx - c0;
    const tz = gz - r0;
    return (
      (h(r0, c0) * (1 - tx) + h(r0, c0 + 1) * tx) * (1 - tz) +
      (h(r0 + 1, c0) * (1 - tx) + h(r0 + 1, c0 + 1) * tx) * tz
    );
  };
  const cellOf = (x: number, z: number) => {
    const col = Math.round((x + r) / cell);
    const row = Math.round((z + r) / cell);
    return col < 0 || row < 0 || col >= n || row >= n ? -1 : row * n + col;
  };
  const flow = flowAccumulation(heights, n, cell);
  const patches = input.soils.map((s) => {
    const xs = s.rings[0].map((p) => p[0]);
    const zs = s.rings[0].map((p) => p[1]);
    return { ...s, box: [Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs)] };
  });
  const sunAt = input.sun && spec.sunDay ? sunTester(input.sun) : null;
  const daylight = input.sun
    ? input.sun.suns.reduce((s, x) => (x.dir.y > 0 ? s + x.hours : s), 0)
    : 0;
  const tanks = input.tanks ?? [];
  const house = input.house ?? null;
  const waters = input.waters ?? input.wells;
  const fieldGround = input.fields.map((f) => hAt(f.x, f.z));
  const wanted = new Set(spec.parts.map((p) => p.id));
  const unknown = new Set<PartId>();
  const missing: Partial<Record<PartId, boolean>> = {
    sun: !sunAt,
    drive: !input.roads,
    haul: !input.roads,
    trees: !input.trees,
    soil:
      !input.soils.length || (kind === "garden" && !input.soils.some((s) => s.farmland != null)),
    septic: !input.fields.length,
    water: kind === "garden" ? !waters.length : !input.wells.length,
    house: !house,
  };
  for (const p of spec.parts) if (missing[p.id]) unknown.add(p.id);

  const spots: HouseSpot[] = [];
  let tried = 0;
  let passed = 0;
  for (let row = 0; row < n; row += step) {
    const z = -r + row * cell;
    for (let col = 0; col < n; col += step) {
      const x = -r + col * cell;
      const inside = boundary
        ? insideRing(boundary, x, z)
        : Math.hypot(x - center[0], z - center[1]) <= NO_PARCEL_RADIUS_M;
      if (!inside) {
        paint(row, col, index("outside"));
        continue;
      }
      tried++;
      const c0 = Math.max(0, col - 1);
      const c1 = Math.min(n - 1, col + 1);
      const r0 = Math.max(0, row - 1);
      const r1 = Math.min(n - 1, row + 1);
      const gx = (h(row, c1) - h(row, c0)) / ((c1 - c0) * cell);
      const gz = (h(r1, col) - h(r0, col)) / ((r1 - r0) * cell);
      const slopePct = Math.hypot(gx, gz) * 100;
      // The turn: long side east–west, north–south, or along the contours; a solar row or a
      // well faces south.
      const turns = spec.turns === "south" ? [0] : [0, Math.PI / 2];
      if (spec.turns === "contour" && slopePct > 2) {
        // Along the contours, kept within a quarter turn so the front still faces south-ish.
        let a = Math.atan2(gx, gz);
        while (a > Math.PI / 2) a -= Math.PI;
        while (a <= -Math.PI / 2) a += Math.PI;
        turns.push(a);
      }
      let best: { out: OutClassId | null; fall: number; f: Footprint } | null = null;
      for (const rotY of turns) {
        const f: Footprint = { x, z, halfW, halfD, rotY };
        const pts = samplePoints(f, 4, 5);
        let out: OutClassId | null = null;
        let lo = Infinity;
        let hi = -Infinity;
        for (const [px, pz] of pts) {
          const i = cellOf(px, pz);
          const inParcel = boundary ? insideRing(boundary, px, pz) : true;
          if (i < 0 || !inParcel) {
            out = "setback";
            break;
          }
          if (
            buildable ? buildable[i] !== 0 : boundary && toRing(boundary, px, pz) < input.setbackM
          ) {
            out = "setback";
            break;
          }
          if (flow.area[i] >= DRAIN_M2) {
            out = "drainage";
            break;
          }
          const y = hAt(px, pz)!;
          lo = Math.min(lo, y);
          hi = Math.max(hi, y);
        }
        // The footprint's own corners, exactly: the sample points are sub-cell centres, and
        // the buildable map is a 3 m grid, so a corner could reach into the setback strip.
        if (!out && boundary) {
          for (const [px, pz] of corners(f)) {
            if (!insideRing(boundary, px, pz) || toRing(boundary, px, pz) < input.setbackM) {
              out = "setback";
              break;
            }
          }
        }
        if (!out && input.roads?.length) {
          const reach = Math.hypot(halfW, halfD) + ROAD_CLEAR_M;
          if (nearestOnRoads(input.roads, x, z) < reach) {
            const edge = [...corners(f), ...samplePoints(f, 4, 5)];
            if (edge.some(([px, pz]) => nearestOnRoads(input.roads!, px, pz) < ROAD_CLEAR_M))
              out = "road";
          }
        }
        if (!out) {
          const g = spec.gap;
          const crowd =
            input.buildings.some((b) => between(f, b) < g.buildings) ||
            input.fields.some((b) => between(f, b) < g.fields) ||
            tanks.some((b) => between(f, b) < g.tanks) ||
            (house != null && g.house > 0 && between(f, house) < g.house);
          if (crowd) out = "building";
        }
        const fall = out ? Infinity : hi - lo;
        if (!best || (best.out && !out) || (!out && fall < best.fall)) best = { out, fall, f };
      }
      if (!best || best.out) {
        paint(row, col, index(best?.out ?? "setback"));
        continue;
      }
      passed++;
      const f = best.f;
      const yh = hAt(x, z)!;
      const parts: Partial<Record<PartId, SpotPart>> = {};
      if (wanted.has("ground")) {
        parts.ground = {
          score: ramp(best.fall, spec.fall[0], spec.fall[1]),
          text: `ground falls ${best.fall.toFixed(1)} m across the footprint (${slopePct.toFixed(0)}% slope)`,
        };
      }
      if (wanted.has("sun")) {
        const day = spec.sunDay === "dec" ? "the shortest day" : "the equinox";
        if (sunAt) {
          const hrs = sunAt(x, z, yh);
          parts.sun = {
            score: daylight > 0 ? clamp01(hrs / daylight) : null,
            text: `${hrs.toFixed(1)} of ${daylight.toFixed(1)} daylight hours of direct sun on ${day}`,
          };
        } else parts.sun = { score: null, text: "sun not checked (no sun study for this land)" };
      }
      if (wanted.has("drive")) {
        if (input.roads) {
          const d = input.roads.length ? nearestOnRoads(input.roads, x, z) : Infinity;
          parts.drive = {
            score: Number.isFinite(d) ? ramp(d, 30, 300) : 0,
            text: Number.isFinite(d)
              ? `${m(d)} straight to the nearest mapped road`
              : "no mapped road nearby",
          };
        } else parts.drive = { score: null, text: "roads unknown" };
      }
      if (wanted.has("haul")) {
        if (input.roads) {
          const [rx, rz, d] = nearestRoadPoint(input.roads, x, z);
          const g = Number.isFinite(d) ? steepestOnLine(hAt, rx, rz, x, z) : null;
          parts.haul = !Number.isFinite(d)
            ? { score: 0, text: "no mapped road nearby" }
            : g == null
              ? { score: null, text: `${m(d)} from the road; its grade is off the land map` }
              : {
                  // Havenland's ramp: full at 5% or less, nil at 15% (each 10 m on the way in).
                  score: ramp(g, 5, 15) * ramp(d, 60, 400),
                  text: `${m(d)} in from the nearest mapped road, steepest ${g.toFixed(0)}% (straight line; ask the hauler what grade they can climb)`,
                };
        } else parts.haul = { score: null, text: "roads unknown" };
      }
      if (wanted.has("trees")) {
        if (input.trees) {
          let clear = 0;
          let near = 0;
          for (const [tx, tz, , w] of input.trees) {
            const d = distanceTo(f, tx, tz);
            if (d < w + 1.5) clear++;
            else if (d < NEAR_TREES_M) near++;
          }
          parts.trees = {
            score: clamp01(1 - 0.15 * clear - 0.03 * near),
            text: `${clear} mapped tree${clear === 1 ? "" : "s"} to clear, ${near} within 30 ft`,
          };
        } else parts.trees = { score: null, text: "trees unknown (no canopy map)" };
      }
      if (wanted.has("soil")) {
        const patch = patches.find(
          (p) =>
            x >= p.box[0] &&
            x <= p.box[2] &&
            z >= p.box[1] &&
            z <= p.box[3] &&
            inRings(p.rings, x, z),
        );
        if (kind === "garden") {
          const fc = patch?.farmland ?? null;
          parts.soil = {
            score: missing.soil ? null : fc ? farmlandScore(fc) : null,
            text: fc
              ? `NRCS farmland class: ${fc.toLowerCase()}`
              : input.soils.length
                ? "no farmland class here"
                : "soil survey unknown",
          };
        } else {
          const rating = (patch?.rating ?? "").toLowerCase();
          const s =
            rating === "not limited"
              ? 1
              : rating === "somewhat limited"
                ? 0.5
                : rating === "very limited"
                  ? 0.1
                  : null;
          parts.soil = {
            score: input.soils.length ? s : null,
            text: patch?.rating
              ? `NRCS rates this soil "${patch.rating}" for dwellings without basements`
              : input.soils.length
                ? "soil not rated here"
                : "soil survey unknown",
          };
        }
      }
      if (wanted.has("septic")) {
        if (input.fields.length) {
          let k = 0;
          for (let i = 1; i < input.fields.length; i++)
            if (between(f, input.fields[i]) < between(f, input.fields[k])) k = i;
          const g = fieldGround[k];
          const drop = g == null ? null : yh - g;
          if (kind === "well") {
            parts.septic = {
              score: drop == null ? null : drop >= 1 ? 1 : drop >= 0 ? 0.6 : 0.2,
              text:
                drop == null
                  ? "drain field off the land grid"
                  : drop >= 0
                    ? `${drop.toFixed(1)} m above the drain field, ${m(between(f, input.fields[k]))} from it`
                    : `${(-drop).toFixed(1)} m below the drain field: groundwater may carry from it`,
            };
          } else {
            parts.septic = {
              score: drop == null ? null : drop >= 0.3 ? 1 : drop >= -0.3 ? 0.6 : 0.2,
              text:
                drop == null
                  ? "drain field off the land grid"
                  : drop >= 0.3
                    ? `${drop.toFixed(1)} m above the drain field: the sewer runs by gravity`
                    : drop >= -0.3
                      ? "level with the drain field: gravity is marginal"
                      : `${(-drop).toFixed(1)} m below the drain field: it would need a pump`,
            };
          }
        } else parts.septic = { score: null, text: "no septic system placed yet" };
      }
      if (wanted.has("water")) {
        const pool = kind === "garden" ? waters : input.wells;
        if (pool.length) {
          const d = Math.min(...pool.map(([wx, wz]) => distanceTo(f, wx, wz)));
          parts.water =
            kind === "garden"
              ? { score: ramp(d, 15, 150), text: `${m(d)} to the nearest well or tank` }
              : { score: ramp(d, 30, 200), text: `${m(d)} to the nearest well` };
        } else {
          parts.water = {
            score: null,
            text: kind === "garden" ? "no well or tank placed yet" : "no well placed yet",
          };
        }
      }
      if (wanted.has("house")) {
        if (house) {
          const d = between(f, house);
          const [good, bad] = spec.house!;
          parts.house = { score: ramp(d, good, bad), text: `${m(d)} from the house` };
        } else parts.house = { score: null, text: "no house placed yet" };
      }
      if (wanted.has("low")) {
        const a = flow.area[cellOf(x, z)];
        parts.low = {
          score: ramp(a, 300, DRAIN_M2),
          text: `${Math.round(a).toLocaleString("en-US")} m² of ground drains through the spot`,
        };
      }

      let sum = 0;
      let wsum = 0;
      for (const p of spec.parts) {
        const s = parts[p.id]?.score;
        if (s == null) continue;
        sum += s * p.weight;
        wsum += p.weight;
      }
      const total = wsum ? sum / wsum : 0;
      paint(row, col, 0, total);
      spots.push({ x, z, rotY: f.rotY, score: total, parts, fallM: best.fall, slopePct });
    }
  }
  spots.sort((a, b) => b.score - a.score);
  const kept: HouseSpot[] = [];
  for (const s of spots) {
    if (kept.length >= 3) break;
    if (kept.every((k) => Math.hypot(k.x - s.x, k.z - s.z) >= SPOT_GAP_M)) kept.push(s);
  }
  return {
    kind,
    cls,
    score,
    n,
    cellM: cell,
    step,
    spots: kept,
    unknown: spec.parts.map((p) => p.id).filter((id) => unknown.has(id)),
    tried,
    passed,
  };

  /** Mark the candidate's cells (its step × step square) with a class, and a score if any. */
  function paint(row: number, col: number, c: number, s = NaN) {
    const r0 = Math.max(0, row - Math.floor(step / 2));
    const c0 = Math.max(0, col - Math.floor(step / 2));
    for (let rr = r0; rr < Math.min(n, r0 + step); rr++) {
      for (let cc = c0; cc < Math.min(n, c0 + step); cc++) {
        cls[rr * n + cc] = c;
        score[rr * n + cc] = s;
      }
    }
  }
}

/** The siting map as an overlay image: candidates from pale amber (worst) to deep green (best). */
export function houseSitingImage(s: HouseSiting, alpha = 0.55): ImageData {
  const img =
    typeof ImageData === "undefined"
      ? ({ width: s.n, height: s.n, data: new Uint8ClampedArray(s.n * s.n * 4) } as ImageData)
      : new ImageData(s.n, s.n);
  const rgb = OUT_CLASSES.map((c) =>
    c.color ? [1, 3, 5].map((k) => parseInt(c.color!.slice(k, k + 2), 16)) : null,
  );
  let lo = Infinity;
  let hi = -Infinity;
  for (let i = 0; i < s.score.length; i++) {
    const v = s.score[i];
    if (Number.isNaN(v)) continue;
    lo = Math.min(lo, v);
    hi = Math.max(hi, v);
  }
  const span = hi - lo || 1;
  for (let i = 0; i < s.cls.length; i++) {
    const v = s.score[i];
    if (!Number.isNaN(v)) {
      const t = (v - lo) / span; // 0 worst, 1 best among the candidates
      const c = [
        Math.round(226 + (47 - 226) * t),
        Math.round(169 + (143 - 169) * t),
        Math.round(59 + (91 - 59) * t),
      ];
      img.data.set([c[0], c[1], c[2], Math.round(255 * (0.35 + 0.45 * t))], i * 4);
    } else {
      const c = rgb[s.cls[i]];
      if (c) img.data.set([c[0], c[1], c[2], Math.round(255 * alpha)], i * 4);
    }
  }
  return img;
}

/** The upright box round an outline (an existing building's), as a footprint. */
export function boxFootprint(points: [number, number][]): Footprint {
  const xs = points.map((p) => p[0]);
  const zs = points.map((p) => p[1]);
  const x0 = Math.min(...xs);
  const x1 = Math.max(...xs);
  const z0 = Math.min(...zs);
  const z1 = Math.max(...zs);
  return {
    x: (x0 + x1) / 2,
    z: (z0 + z1) / 2,
    halfW: (x1 - x0) / 2,
    halfD: (z1 - z0) / 2,
    rotY: 0,
  };
}

/** One line on why a spot ranks where it does: its strongest and weakest known parts. */
export function spotSummary(spot: HouseSpot, kind: SiteKind = "house"): string {
  const known = KINDS[kind].parts.filter((p) => spot.parts[p.id]?.score != null);
  if (!known.length) return "nothing known to score it by";
  const by = [...known].sort((a, b) => spot.parts[b.id]!.score! - spot.parts[a.id]!.score!);
  const best = by[0];
  const worst = by[by.length - 1];
  if (best === worst) return spot.parts[best.id]!.text;
  return `${spot.parts[best.id]!.text}; weakest: ${spot.parts[worst.id]!.text}`;
}
