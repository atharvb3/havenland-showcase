/**
 * Slope from the land's elevation grid (USGS 3DEP, as the 3D view loads it): an n x n grid
 * of heights over a square of half-width r metres, row 0 north, column 0 west.
 */

export const SLOPE_CLASSES = [
  { max: 8, label: "Gentle", note: "under 8°: easy to build and farm", color: [46, 160, 110] },
  { max: 15, label: "Moderate", note: "8–15°: buildable with some grading", color: [232, 196, 72] },
  { max: 25, label: "Steep", note: "15–25°: costly to build, erosion risk", color: [230, 120, 50] },
  { max: 90, label: "Very steep", note: "over 25°: avoid building", color: [190, 40, 40] },
] as const;

export const classOf = (deg: number) => SLOPE_CLASSES.findIndex((c) => deg < c.max);

/** Slope in degrees at every grid point (central differences; one-sided at the edges). */
export function slopeGrid(heights: Float32Array, n: number, cellM: number): Float32Array {
  const out = new Float32Array(n * n);
  const h = (r: number, c: number) => heights[r * n + c];
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      const c0 = Math.max(0, c - 1);
      const c1 = Math.min(n - 1, c + 1);
      const r0 = Math.max(0, r - 1);
      const r1 = Math.min(n - 1, r + 1);
      const dx = (h(r, c1) - h(r, c0)) / ((c1 - c0) * cellM);
      const dz = (h(r1, c) - h(r0, c)) / ((r1 - r0) * cellM);
      out[r * n + c] = (Math.atan(Math.hypot(dx, dz)) * 180) / Math.PI;
    }
  }
  return out;
}

/** Even-odd point in polygon for [x, z] rings in the land frame. */
function inside(ring: [number, number][], x: number, z: number): boolean {
  let hit = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, zi] = ring[i];
    const [xj, zj] = ring[j];
    if (zi > z !== zj > z && x < xi + ((z - zi) * (xj - xi)) / (zj - zi)) hit = !hit;
  }
  return hit;
}

export interface SlopeBreakdown {
  /** Area counted, m² (the parcel, or the whole square). */
  areaM2: number;
  /** Share of that area in each of SLOPE_CLASSES, 0-1. */
  shares: number[];
  meanDeg: number;
  /** True when part of the parcel lies outside the elevation grid (so it isn't counted). */
  clipped: boolean;
}

/**
 * How the slope divides up over a polygon (points in the land frame, metres east and south of
 * the centre), or over the whole grid when there's no polygon. Each grid point stands for one
 * cell of the grid's spacing.
 */
export function slopeBreakdown(
  slopes: Float32Array,
  n: number,
  r: number,
  ring: [number, number][] | null,
): SlopeBreakdown {
  const cell = (2 * r) / (n - 1);
  const counts = SLOPE_CLASSES.map(() => 0);
  let total = 0;
  let sum = 0;
  let minX = -r;
  let maxX = r;
  let minZ = -r;
  let maxZ = r;
  let clipped = false;
  if (ring) {
    const xs = ring.map((p) => p[0]);
    const zs = ring.map((p) => p[1]);
    [minX, maxX, minZ, maxZ] = [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)];
    clipped = minX < -r || maxX > r || minZ < -r || maxZ > r;
  }
  const c0 = Math.max(0, Math.floor((minX + r) / cell));
  const c1 = Math.min(n - 1, Math.ceil((maxX + r) / cell));
  const r0 = Math.max(0, Math.floor((minZ + r) / cell));
  const r1 = Math.min(n - 1, Math.ceil((maxZ + r) / cell));
  for (let row = r0; row <= r1; row++) {
    const z = -r + row * cell;
    for (let col = c0; col <= c1; col++) {
      const x = -r + col * cell;
      if (ring && !inside(ring, x, z)) continue;
      const s = slopes[row * n + col];
      counts[classOf(s)]++;
      sum += s;
      total++;
    }
  }
  return {
    areaM2: total * cell * cell,
    shares: counts.map((k) => (total ? k / total : 0)),
    meanDeg: total ? sum / total : 0,
    clipped,
  };
}

/**
 * An overlay image of the slope classes (row 0 north), tinted over the land; outside the
 * polygon (when given) it's left clear so the parcel stands out.
 */
export function slopeImage(
  slopes: Float32Array,
  n: number,
  r: number,
  ring: [number, number][] | null,
  alpha = 0.55,
): ImageData {
  const img = new ImageData(n, n);
  const cell = (2 * r) / (n - 1);
  for (let row = 0; row < n; row++) {
    for (let col = 0; col < n; col++) {
      const i = row * n + col;
      const inParcel = !ring || inside(ring, -r + col * cell, -r + row * cell);
      const [cr, cg, cb] = SLOPE_CLASSES[classOf(slopes[i])].color;
      img.data.set([cr, cg, cb, Math.round(255 * alpha * (inParcel ? 1 : 0.25))], i * 4);
    }
  }
  return img;
}
