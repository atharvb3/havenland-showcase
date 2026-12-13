import { slopeGrid } from "./slope";

/**
 * Buildable area: where on the parcel a building could go, from what's mapped. A grid cell is
 * out when it's off the parcel, within the setback strip along the parcel line, steeper than
 * the chosen limit, in FEMA's 100-year floodplain, or in (or within a buffer of) a mapped
 * wetland. The setback, slope limit and buffer are the person's choices until the law layer
 * supplies the district's numbers. A layer that couldn't be read is "unknown", and the result
 * says so rather than counting that ground as clear.
 */

export type Ring = [number, number][];

/** Why a cell is out, in the order they're tested (the first that applies is shown). */
export const REASONS = [
  { key: "parcel", label: "Off the parcel", color: [0, 0, 0, 0] },
  { key: "setback", label: "Setback strip", color: [120, 120, 190, 150] },
  { key: "flood", label: "100-year floodplain", color: [40, 110, 220, 170] },
  { key: "wetland", label: "Wetland or its buffer", color: [20, 160, 170, 170] },
  { key: "slope", label: "Too steep", color: [200, 60, 50, 150] },
] as const;
export type Reason = (typeof REASONS)[number]["key"];
const BUILDABLE_COLOR = [70, 190, 110, 110];

export interface BuildableOptions {
  heights: Float32Array;
  n: number;
  radius: number;
  /** The parcel, in the land frame; null: the whole square. */
  parcel: Ring | null;
  setbackM: number;
  maxSlopeDeg: number;
  /** Outlines in the land frame (rings read even-odd), or null where the source is unknown. */
  flood: Ring[][] | null;
  wetlands: Ring[][] | null;
  wetlandBufferM: number;
}

export interface Buildable {
  /** Per grid cell: 0 buildable, else 1 + the index of its reason in REASONS. */
  cells: Uint8Array;
  n: number;
  cellM: number;
  parcelM2: number;
  buildableM2: number;
  /** Area each reason takes out of the parcel (the first reason that applies), m². */
  outM2: Record<Reason, number>;
  /** The largest single piece of buildable ground, m². */
  largestM2: number;
  unknown: ("flood" | "wetlands")[];
}

function insideRing(ring: Ring, x: number, z: number): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, zi] = ring[i];
    const [xj, zj] = ring[j];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

function distToRing(ring: Ring, x: number, z: number): number {
  let best = Infinity;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [ax, az] = ring[j];
    const [bx, bz] = ring[i];
    const dx = bx - ax;
    const dz = bz - az;
    const l2 = dx * dx + dz * dz || 1;
    const t = Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / l2));
    best = Math.min(best, Math.hypot(x - ax - dx * t, z - az - dz * t));
  }
  return best;
}

/** A mask of the cells inside any of the areas (each area's rings read even-odd). */
function maskOf(areas: Ring[][], n: number, r: number, cell: number): Uint8Array {
  const m = new Uint8Array(n * n);
  for (const rings of areas) {
    const pts = rings.flat();
    if (!pts.length) continue;
    const xs = pts.map((p) => p[0]);
    const zs = pts.map((p) => p[1]);
    const c0 = Math.max(0, Math.floor((Math.min(...xs) + r) / cell));
    const c1 = Math.min(n - 1, Math.ceil((Math.max(...xs) + r) / cell));
    const r0 = Math.max(0, Math.floor((Math.min(...zs) + r) / cell));
    const r1 = Math.min(n - 1, Math.ceil((Math.max(...zs) + r) / cell));
    for (let row = r0; row <= r1; row++) {
      for (let col = c0; col <= c1; col++) {
        const x = col * cell - r;
        const z = row * cell - r;
        let odd = false;
        for (const ring of rings) if (insideRing(ring, x, z)) odd = !odd;
        if (odd) m[row * n + col] = 1;
      }
    }
  }
  return m;
}

/** Grow a mask by `by` metres (a chamfer distance transform, within ~8 %). */
function grow(mask: Uint8Array, n: number, cell: number, by: number): Uint8Array {
  if (by <= 0) return mask;
  const d = new Float32Array(n * n).fill(Infinity);
  for (let i = 0; i < n * n; i++) if (mask[i]) d[i] = 0;
  const a = cell;
  const b = cell * Math.SQRT2;
  const relax = (i: number, j: number, w: number) => {
    if (d[j] + w < d[i]) d[i] = d[j] + w;
  };
  for (let row = 0; row < n; row++) {
    for (let col = 0; col < n; col++) {
      const i = row * n + col;
      if (col > 0) relax(i, i - 1, a);
      if (row > 0) {
        relax(i, i - n, a);
        if (col > 0) relax(i, i - n - 1, b);
        if (col < n - 1) relax(i, i - n + 1, b);
      }
    }
  }
  for (let row = n - 1; row >= 0; row--) {
    for (let col = n - 1; col >= 0; col--) {
      const i = row * n + col;
      if (col < n - 1) relax(i, i + 1, a);
      if (row < n - 1) {
        relax(i, i + n, a);
        if (col < n - 1) relax(i, i + n + 1, b);
        if (col > 0) relax(i, i + n - 1, b);
      }
    }
  }
  const out = new Uint8Array(n * n);
  for (let i = 0; i < n * n; i++) if (d[i] <= by) out[i] = 1;
  return out;
}

export function buildable(o: BuildableOptions): Buildable {
  const { n, radius: r, parcel } = o;
  const cell = (2 * r) / (n - 1);
  const slopes = slopeGrid(o.heights, n, cell);
  const flood = o.flood ? maskOf(o.flood, n, r, cell) : null;
  const wet = o.wetlands ? grow(maskOf(o.wetlands, n, r, cell), n, cell, o.wetlandBufferM) : null;
  const cells = new Uint8Array(n * n);
  const outM2 = Object.fromEntries(REASONS.map((x) => [x.key, 0])) as Record<Reason, number>;
  const area = cell * cell;
  let parcelM2 = 0;
  for (let row = 0; row < n; row++) {
    for (let col = 0; col < n; col++) {
      const i = row * n + col;
      const x = col * cell - r;
      const z = row * cell - r;
      let reason: Reason | null = null;
      if (parcel && !insideRing(parcel, x, z)) reason = "parcel";
      else if (parcel && o.setbackM > 0 && distToRing(parcel, x, z) < o.setbackM) reason = "setback";
      else if (flood?.[i]) reason = "flood";
      else if (wet?.[i]) reason = "wetland";
      else if (slopes[i] > o.maxSlopeDeg) reason = "slope";
      if (reason !== "parcel") parcelM2 += area;
      if (reason) {
        cells[i] = 1 + REASONS.findIndex((x) => x.key === reason);
        if (reason !== "parcel") outM2[reason] += area;
      }
    }
  }
  // The largest connected piece of buildable ground (4-neighbour flood fill).
  const seen = new Uint8Array(n * n);
  let largest = 0;
  const stack: number[] = [];
  for (let s = 0; s < n * n; s++) {
    if (cells[s] || seen[s]) continue;
    let size = 0;
    stack.push(s);
    seen[s] = 1;
    while (stack.length) {
      const i = stack.pop()!;
      size++;
      const row = Math.floor(i / n);
      const col = i % n;
      for (const j of [col > 0 ? i - 1 : -1, col < n - 1 ? i + 1 : -1, row > 0 ? i - n : -1, row < n - 1 ? i + n : -1]) {
        if (j >= 0 && !cells[j] && !seen[j]) {
          seen[j] = 1;
          stack.push(j);
        }
      }
    }
    largest = Math.max(largest, size);
  }
  const outTotal = REASONS.reduce((s, x) => (x.key === "parcel" ? s : s + outM2[x.key]), 0);
  return {
    cells,
    n,
    cellM: cell,
    parcelM2,
    buildableM2: parcelM2 - outTotal,
    outM2,
    largestM2: largest * area,
    unknown: [...(o.flood ? [] : ["flood" as const]), ...(o.wetlands ? [] : ["wetlands" as const])],
  };
} // prettier-ignore

/** The map overlay (row 0 north): buildable green, each reason its colour, off-parcel clear. */
export function buildableImage(b: Buildable): ImageData {
  const img = new ImageData(b.n, b.n);
  for (let i = 0; i < b.cells.length; i++) {
    const c = b.cells[i] ? REASONS[b.cells[i] - 1].color : BUILDABLE_COLOR;
    img.data.set(c, i * 4);
  }
  return img;
}
