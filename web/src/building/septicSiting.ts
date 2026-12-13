import { distanceTo, type Footprint } from "./defensible";
import {
  between,
  corners,
  crosses,
  insideRing,
  septicFall,
  servedBuilding,
  toRing,
} from "./setbacks";
import { SEPTIC, septicParts } from "./septic";

/**
 * Where on the land a septic drain field could go: every grid point (in the parcel, or near the
 * site without one) is classed by what rules it out first — a setback (100 ft from a well,
 * 10 ft from a building or the property line), ground steeper than 15%, then the soil's NRCS
 * rating for septic absorption fields. The roomiest suitable spot is the point furthest from
 * anything unsuitable, and a field fits there when the clear disc holds the whole field at
 * any turn. Setbacks and the slope limit are Havenland's rules of thumb (see setbacks.ts); the
 * county decides, after a percolation test.
 */

const FT = 0.3048;
export const WELL_SETBACK_M = 100 * FT;
export const BUILDING_SETBACK_M = 10 * FT;
export const LINE_SETBACK_M = 10 * FT;
export const MAX_SLOPE_PCT = 15;
/** Radius of the disc that holds the drain field at any turn: its half-diagonal. */
export const FIELD_CLEAR_M = Math.hypot(SEPTIC.field.halfW, SEPTIC.field.halfD);
/** Without a parcel, how far around the centre point to look. */
export const NO_PARCEL_RADIUS_M = 150;

export const SITING_CLASSES = [
  { id: "outside", label: "Not assessed", color: null },
  { id: "good", label: "Good: soil not limited", color: "#2f8f5b" },
  { id: "fair", label: "Fair: soil somewhat limited", color: "#e2a93b" },
  { id: "poor", label: "Soil very limited", color: "#c4513c" },
  { id: "unrated", label: "Soil not rated or not surveyed", color: "#9a9a9a" },
  { id: "steep", label: `Steeper than ${MAX_SLOPE_PCT}%`, color: "#7a5195" },
  { id: "setback", label: "Inside a setback", color: "#33414a" },
] as const;

export type SitingClassId = (typeof SITING_CLASSES)[number]["id"];

/** A soil map unit's polygon in the land frame, with its septic rating. */
export interface SoilPatch {
  rings: [number, number][][];
  rating: string | null;
}

export interface SitingInput {
  heights: Float32Array;
  n: number;
  r: number;
  /** Parcel ring in the land frame; null to look around the centre instead. */
  boundary: [number, number][] | null;
  center: [number, number];
  soils: SoilPatch[];
  wells: [number, number][];
  buildings: Footprint[];
}

export interface Siting {
  /** Class index into SITING_CLASSES per grid point (row 0 north, column 0 west). */
  cls: Uint8Array;
  n: number;
  cellM: number;
  /** Area in each class, m². */
  areaM2: Record<SitingClassId, number>;
  /** The point furthest from anything unsuitable (good soil first, else fair), if any. */
  best: { x: number; z: number; clearM: number; soil: "good" | "fair"; fits: boolean } | null;
}

function inRings(rings: [number, number][][], x: number, z: number): boolean {
  let hit = false;
  for (const ring of rings) if (insideRing(ring, x, z)) hit = !hit;
  return hit;
}

export function septicSiting(input: SitingInput): Siting {
  const { heights, n, r, boundary, center, soils, wells, buildings } = input;
  const cell = (2 * r) / (n - 1);
  const cls = new Uint8Array(n * n);
  const patches = soils.map((s) => {
    const xs = s.rings[0].map((p) => p[0]);
    const zs = s.rings[0].map((p) => p[1]);
    const rating = (s.rating ?? "").toLowerCase();
    const id: SitingClassId =
      rating === "not limited"
        ? "good"
        : rating === "somewhat limited"
          ? "fair"
          : rating === "very limited"
            ? "poor"
            : "unrated";
    return {
      ...s,
      id,
      box: [Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs)],
    };
  });
  const index = (id: SitingClassId) => SITING_CLASSES.findIndex((c) => c.id === id);
  const h = (row: number, col: number) => heights[row * n + col];

  for (let row = 0; row < n; row++) {
    const z = -r + row * cell;
    for (let col = 0; col < n; col++) {
      const x = -r + col * cell;
      const inside = boundary
        ? insideRing(boundary, x, z)
        : Math.hypot(x - center[0], z - center[1]) <= NO_PARCEL_RADIUS_M;
      if (!inside) continue;
      let id: SitingClassId;
      if (
        wells.some(([wx, wz]) => Math.hypot(x - wx, z - wz) < WELL_SETBACK_M) ||
        buildings.some((b) => distanceTo(b, x, z) < BUILDING_SETBACK_M) ||
        (boundary && toRing(boundary, x, z) < LINE_SETBACK_M)
      ) {
        id = "setback";
      } else {
        const c0 = Math.max(0, col - 1);
        const c1 = Math.min(n - 1, col + 1);
        const r0 = Math.max(0, row - 1);
        const r1 = Math.min(n - 1, row + 1);
        const dx = (h(row, c1) - h(row, c0)) / ((c1 - c0) * cell);
        const dz = (h(r1, col) - h(r0, col)) / ((r1 - r0) * cell);
        if (Math.hypot(dx, dz) * 100 > MAX_SLOPE_PCT) {
          id = "steep";
        } else {
          const patch = patches.find(
            (p) =>
              x >= p.box[0] &&
              x <= p.box[2] &&
              z >= p.box[1] &&
              z <= p.box[3] &&
              inRings(p.rings, x, z),
          );
          id = patch ? patch.id : "unrated";
        }
      }
      cls[row * n + col] = index(id);
    }
  }

  const areaM2 = Object.fromEntries(SITING_CLASSES.map((c) => [c.id, 0])) as Record<
    SitingClassId,
    number
  >;
  for (let i = 0; i < cls.length; i++) {
    if (cls[i]) areaM2[SITING_CLASSES[cls[i]].id] += cell * cell;
  }

  let best: Siting["best"] = null;
  for (const soil of ["good", "fair"] as const) {
    // Good soil alone, else good or fair: how far each point is from anything else.
    const ok = new Set(soil === "good" ? [index("good")] : [index("good"), index("fair")]);
    const clear = clearance(cls, n, (v) => ok.has(v));
    let at = -1;
    for (let i = 0; i < clear.length; i++)
      if (clear[i] > 0 && (at < 0 || clear[i] > clear[at])) at = i;
    if (at >= 0) {
      const clearM = clear[at] * cell;
      best = {
        x: -r + (at % n) * cell,
        z: -r + Math.floor(at / n) * cell,
        clearM,
        soil,
        fits: clearM >= FIELD_CLEAR_M,
      };
      if (best.fits) break;
    }
  }
  return { cls, n, cellM: cell, areaM2, best };
}

/**
 * Distance (in cells) from each `ok` point to the nearest point that isn't, by a two-pass
 * chamfer transform (1 along rows and columns, √2 diagonally); 0 where not ok. The grid's edge
 * counts as not ok.
 */
export function clearance(cls: Uint8Array, n: number, ok: (v: number) => boolean): Float32Array {
  const d = new Float32Array(n * n);
  const D = Math.SQRT2;
  for (let i = 0; i < n * n; i++) d[i] = ok(cls[i]) ? Infinity : 0;
  const at = (row: number, col: number) =>
    row < 0 || col < 0 || row >= n || col >= n ? 0 : d[row * n + col];
  for (let row = 0; row < n; row++) {
    for (let col = 0; col < n; col++) {
      const i = row * n + col;
      if (d[i] === 0) continue;
      d[i] = Math.min(
        d[i],
        at(row, col - 1) + 1,
        at(row - 1, col) + 1,
        at(row - 1, col - 1) + D,
        at(row - 1, col + 1) + D,
      );
    }
  }
  for (let row = n - 1; row >= 0; row--) {
    for (let col = n - 1; col >= 0; col--) {
      const i = row * n + col;
      if (d[i] === 0) continue;
      d[i] = Math.min(
        d[i],
        at(row, col + 1) + 1,
        at(row + 1, col) + 1,
        at(row + 1, col + 1) + D,
        at(row + 1, col - 1) + D,
      );
    }
  }
  return d;
}

/** The siting map as an overlay image, one pixel per grid point. */
export function sitingImage(s: Siting, alpha = 0.55): ImageData {
  const img = new ImageData(s.n, s.n);
  const rgb = SITING_CLASSES.map((c) =>
    c.color ? [1, 3, 5].map((k) => parseInt(c.color!.slice(k, k + 2), 16)) : null,
  );
  for (let i = 0; i < s.cls.length; i++) {
    const c = rgb[s.cls[i]];
    if (c) img.data.set([c[0], c[1], c[2], Math.round(255 * alpha)], i * 4);
  }
  return img;
}

/** Where a septic block goes so its drain field is centred on (x, z), keeping its turn. */
export function septicBlockFor(x: number, z: number, rotY: number): [number, number] {
  const fz = SEPTIC.field.centerZ;
  return [x - fz * Math.sin(rotY), z - fz * Math.cos(rotY)];
}

export interface SepticPlacement {
  /** Where the septic block goes (its tank), and its turn. */
  x: number;
  z: number;
  rotY: number;
  /** The drain field's centre. */
  fieldX: number;
  fieldZ: number;
  /** True when the building drains down to the tank and the tank down to the field. */
  gravity: boolean;
  /** Ground falls, metres (positive is downhill): building to tank, tank to the field's top. */
  tankDropM: number | null;
  fieldDropM: number | null;
  /** The building the tank serves (nearest), by index into the buildings given. */
  building: number | null;
}

const TURNS = 36;

/**
 * The tank and turn for a drain field centred at (fx, fz): every turn in 10° steps, keeping
 * the tank 5 ft clear of buildings and inside the parcel, with the tank between the building
 * it serves (the nearest with plumbing) and the field (the sewer doesn't cross the field). Of those, a turn where the
 * nearest building's ground is above the tank and the tank above the whole field wins, with
 * the shortest sewer; else the turn closest to draining by gravity. Null if no turn fits.
 */
export function orientSeptic(
  fx: number,
  fz: number,
  buildings: Footprint[],
  heightAt: (x: number, z: number) => number | null,
  boundary: [number, number][] | null,
  /** Which buildings have plumbing (the tank serves the nearest of those). */
  plumbing: boolean[] = buildings.map(() => true),
): SepticPlacement | null {
  let best: { p: SepticPlacement; score: number } | null = null;
  for (let t = 0; t < TURNS; t++) {
    const rotY = (t / TURNS) * 2 * Math.PI - Math.PI;
    const [x, z] = septicBlockFor(fx, fz, rotY);
    const { tank, field } = septicParts(x, z, rotY);
    if (boundary && !corners(tank).every(([cx, cz]) => insideRing(boundary, cx, cz))) continue;
    const gaps = buildings.map((b) => between(tank, b));
    if (gaps.some((g) => g < 5 * FT)) continue;
    const k = servedBuilding(tank, buildings, plumbing);
    if (k != null && crosses(field, [buildings[k].x, buildings[k].z], [tank.x, tank.z])) continue;
    const fall = septicFall(tank, field, k == null ? null : buildings[k], heightAt);
    if (!fall) continue;
    const tankDropM = fall.tankDropM;
    const gravity = fall.fieldDropM >= 0 && (tankDropM == null || tankDropM >= 0);
    const sewer = k == null ? 0 : gaps[k];
    // Gravity first; then the least uphill; then the shortest sewer.
    const uphill = Math.max(0, -fall.fieldDropM) + Math.max(0, -(tankDropM ?? 0));
    const score = (gravity ? 0 : 1000 + uphill * 100) + sewer;
    const p: SepticPlacement = {
      x,
      z,
      rotY,
      fieldX: fx,
      fieldZ: fz,
      gravity,
      tankDropM,
      fieldDropM: fall.fieldDropM,
      building: k,
    };
    if (!best || score < best.score) best = { p, score };
  }
  return best?.p ?? null;
}

/**
 * Where to put the septic block: of the points where a drain field fits on suitable soil
 * (good, else fair), clear of every setback at any turn, the nearest to the buildings whose
 * best turn drains by gravity from building to tank to field (orientSeptic). When none does,
 * the nearest whose turn comes closest, with gravity false: it would need a pump. Null when no
 * field fits at all.
 */
export function placeSeptic(
  siting: Siting,
  input: Pick<SitingInput, "boundary" | "buildings"> & { plumbing?: boolean[] },
  heightAt: (x: number, z: number) => number | null,
  maxTries = 300,
): SepticPlacement | null {
  const { cls, n, cellM } = siting;
  const r = ((n - 1) * cellM) / 2;
  const index = (id: SitingClassId) => SITING_CLASSES.findIndex((c) => c.id === id);
  let fallback: SepticPlacement | null = null;
  for (const soil of ["good", "fair"] as const) {
    const ok = new Set(soil === "good" ? [index("good")] : [index("good"), index("fair")]);
    const clear = clearance(cls, n, (v) => ok.has(v));
    const fits: { x: number; z: number; d: number }[] = [];
    for (let i = 0; i < clear.length; i++) {
      if (clear[i] * cellM < FIELD_CLEAR_M) continue;
      const x = -r + (i % n) * cellM;
      const z = -r + Math.floor(i / n) * cellM;
      const d = input.buildings.length
        ? Math.min(...input.buildings.map((b) => distanceTo(b, x, z)))
        : 0;
      fits.push({ x, z, d });
    }
    fits.sort((a, b) => a.d - b.d);
    // Spread the tries over the candidates, nearest first.
    const step = Math.max(1, Math.floor(fits.length / maxTries));
    for (let i = 0; i < fits.length; i += step) {
      const p = orientSeptic(
        fits[i].x,
        fits[i].z,
        input.buildings,
        heightAt,
        input.boundary,
        input.plumbing,
      );
      if (!p) continue;
      if (p.gravity) return p;
      fallback ??= p;
    }
  }
  return fallback;
}
