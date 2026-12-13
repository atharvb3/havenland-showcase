import {
  editReach,
  outline,
  pathLand,
  pathLength,
  signedDistance,
  type HeightAt,
  type LandEdit,
  type LandShape,
  type LevelEdit,
  type PadSide,
  type SwaleEdit,
} from "./edits";

/**
 * Measurements for the land edits that hold, move or protect ground: retaining walls on a pad's
 * sides, a swale's fall and where it would pond, and the silt fence along disturbed ground's
 * downhill edge. Each reads the ground before the edit (`before`).
 */

export interface PadWall {
  side: PadSide;
  lengthM: number;
  /** The tallest the wall stands (pad to the ground beside it), m, and its face area, m². */
  maxHeightM: number;
  faceM2: number;
}

/** The retaining walls a pad has: each walled side's length, tallest height and face area. */
export function padWalls(e: LevelEdit, before: HeightAt): PadWall[] {
  if (e.shape.kind !== "rect" || !e.walls?.length) return [];
  const { x, z, w, d, rot } = e.shape;
  const c = Math.cos(rot);
  const s = Math.sin(rot);
  const toLand = (u: number, v: number): [number, number] => [x + u * c + v * s, z - u * s + v * c];
  const out = 0.3; // just outside the pad, where the wall's foot (or top) meets the ground
  return e.walls.map((side) => {
    const along = side === "n" || side === "s";
    const len = along ? w : d;
    const n = Math.max(2, Math.ceil(len / 0.5));
    let max = 0;
    let face = 0;
    for (let i = 0; i < n; i++) {
      const t = -len / 2 + ((i + 0.5) * len) / n;
      const [u, v] =
        side === "n" ? [t, -d / 2 - out] : side === "s" ? [t, d / 2 + out] : side === "e" ? [w / 2 + out, t] : [-w / 2 - out, t];
      const g = before(...toLand(u, v));
      if (g == null) continue;
      const hgt = Math.abs(g - e.y);
      max = Math.max(max, hgt);
      face += (hgt * len) / n;
    }
    return { side, lengthM: len, maxHeightM: max, faceM2: face };
  });
} // prettier-ignore

export interface SwaleReport {
  lengthM: number;
  /** Ground fall from the start to the end, m (positive: water runs toward the end). */
  fallM: number;
  gradePct: number;
  /** Where along the line water would sit behind higher ground instead of running on, m. */
  pondsAt: number[];
}

/** A swale's bottom follows the ground: whether it falls one way all along, and where not. */
export function swaleReport(e: SwaleEdit, before: HeightAt): SwaleReport | null {
  const pts = pathLand(e.shape);
  const length = pathLength(e.shape);
  if (pts.length < 2 || length <= 0) return null;
  const samples: { s: number; g: number }[] = [];
  let run = 0;
  for (let i = 0; i + 1 < pts.length; i++) {
    const [ax, az] = pts[i];
    const [bx, bz] = pts[i + 1];
    const len = Math.hypot(bx - ax, bz - az);
    const n = Math.max(1, Math.ceil(len));
    for (let k = i ? 1 : 0; k <= n; k++) {
      const g = before(ax + ((bx - ax) * k) / n, az + ((bz - az) * k) / n);
      if (g == null) return null;
      samples.push({ s: run + (len * k) / n, g });
    }
    run += len;
  }
  const fall = samples[0].g - samples[samples.length - 1].g;
  // Walk downstream (toward the lower end): wherever the ground rises 5 cm above the lowest
  // point passed so far, water would stop there.
  const down = fall >= 0 ? samples : [...samples].reverse();
  const pondsAt: number[] = [];
  let low = Infinity;
  let blocked = false;
  for (const p of down) {
    if (p.g < low) {
      low = p.g;
      blocked = false;
    } else if (p.g - low > 0.05 && !blocked) {
      pondsAt.push(p.s);
      blocked = true;
    }
  }
  return { lengthM: length, fallM: fall, gradePct: (Math.abs(fall) / length) * 100, pondsAt };
}

/**
 * Silt fence: the stretch of a disturbed area's edge that the ground falls away from, where
 * runoff would carry soil off. Measured round the edit's shape grown by its slopes.
 */
export function siltFenceM(e: LandEdit, before: HeightAt): number {
  const r = editReach(e, before);
  const grown = { ...e.shape, w: e.shape.w + 2 * r, d: e.shape.kind === "path" ? e.shape.d : e.shape.d + 2 * r };
  const ring = outline(grown, 32);
  let total = 0;
  for (let i = 0; i < ring.length; i++) {
    const [ax, az] = ring[i];
    const [bx, bz] = ring[(i + 1) % ring.length];
    const len = Math.hypot(bx - ax, bz - az);
    if (len < 1e-6) continue;
    const [mx, mz] = [(ax + bx) / 2, (az + bz) / 2];
    // The normal that points out of the shape.
    let [nx, nz] = [-(bz - az) / len, (bx - ax) / len];
    if (signedDistance(grown, mx + nx, mz + nz) < signedDistance(grown, mx - nx, mz - nz)) [nx, nz] = [-nx, -nz];
    const here = before(mx, mz);
    const away = before(mx + 2 * nx, mz + 2 * nz);
    if (here != null && away != null && away < here - 0.02) total += len;
  }
  return total;
} // prettier-ignore

/** A path shape through land-frame points. */
export function pathThrough(pts: [number, number][], w: number): LandShape {
  return {
    kind: "path",
    x: pts[0][0],
    z: pts[0][1],
    w,
    d: w,
    rot: 0,
    points: pts.map(([x, z]) => [
      Math.round((x - pts[0][0]) * 100) / 100,
      Math.round((z - pts[0][1]) * 100) / 100,
    ]),
  };
}

export interface EasementReport {
  lengthM: number;
  areaM2: number;
  /** How much of its length runs on the parcel and off it (on a neighbour's land), m. */
  onParcelM: number;
  offParcelM: number;
}

/** An easement's length and area, split between the parcel and the land beyond it. */
export function easementReport(
  shape: LandShape,
  parcel: [number, number][] | null,
  inside: (ring: [number, number][], x: number, z: number) => boolean,
): EasementReport {
  const pts = pathLand(shape);
  let on = 0;
  let off = 0;
  for (let i = 0; i + 1 < pts.length; i++) {
    const [ax, az] = pts[i];
    const [bx, bz] = pts[i + 1];
    const len = Math.hypot(bx - ax, bz - az);
    const n = Math.max(1, Math.ceil(len));
    for (let k = 0; k < n; k++) {
      const t = (k + 0.5) / n;
      if (!parcel || inside(parcel, ax + (bx - ax) * t, az + (bz - az) * t)) on += len / n;
      else off += len / n;
    }
  }
  const length = on + off;
  return { lengthM: length, areaM2: length * shape.w, onParcelM: on, offParcelM: off };
}

/**
 * A fence that closes on itself (its last point within 2 m of its first) makes a paddock:
 * the area it encloses, m², or null for an open run.
 */
export function enclosedM2(shape: LandShape): number | null {
  const pts = pathLand(shape);
  if (pts.length < 4) return null;
  const [fx, fz] = pts[0];
  const [lx, lz] = pts[pts.length - 1];
  if (Math.hypot(lx - fx, lz - fz) > 2) return null;
  let twice = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    const [x0, z0] = pts[i];
    const [x1, z1] = pts[i + 1];
    twice += x0 * z1 - x1 * z0;
  }
  return Math.abs(twice) / 2;
}
