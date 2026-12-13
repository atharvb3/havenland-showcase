import type { LonLat } from "./geometry";

/**
 * Laying a scanned plat (or any map image) over the map: the person matches points on the
 * image to the same points on the map (a section corner, a road crossing, a found pin), and
 * the image is fitted to them by least squares. Two or three matches fit a similarity (move,
 * turn, scale: a plat drawn to scale); four or more fit an affine (also a skew or a stretch,
 * as a scanner or a photocopy adds). With more matches than the fit needs, each match's miss
 * shows how well the image agrees with the map.
 */

const M_PER_DEG = 111_320;
const RAD = Math.PI / 180;

/** A match: a pixel on the image (x right, y down) and the map point it is. */
export interface Match {
  px: [number, number];
  at: LonLat;
}

export interface Fit {
  kind: "similarity" | "affine";
  /** Image pixel → [lon, lat]. */
  toMap: (x: number, y: number) => LonLat;
  /** The image's corners on the map: top-left, top-right, bottom-right, bottom-left. */
  corners: [LonLat, LonLat, LonLat, LonLat];
  /** Each match's miss in metres (0 when the fit has no spare matches). */
  misses: number[];
  /** Root-mean-square miss in metres, or null when there are no spare matches to check by. */
  rms: number | null;
  /** Ground metres per image pixel (the scale, averaged over both directions). */
  mPerPx: number;
}

/** How close a map click must be to a parcel corner to be taken as that corner. */
export const SNAP_M = 12;

/**
 * A map click taken as the nearest corner of the parcel boundary when one is within maxM
 * metres (plats are matched at corners, and a click is rarely exactly on one), else as clicked.
 */
export function snapToCorner(
  p: LonLat,
  corners: LonLat[],
  maxM = SNAP_M,
): { at: LonLat; corner: number | null } {
  const kx = M_PER_DEG * Math.cos(p[1] * RAD);
  let best: number | null = null;
  let bestD = maxM;
  corners.forEach((c, i) => {
    const d = Math.hypot((c[0] - p[0]) * kx, (c[1] - p[1]) * M_PER_DEG);
    if (d <= bestD) {
      best = i;
      bestD = d;
    }
  });
  return best === null ? { at: p, corner: null } : { at: corners[best], corner: best };
}

/** The fit for the matches, or null with fewer than two (or when they coincide). */
export function fitImage(matches: Match[], width: number, height: number): Fit | null {
  if (matches.length < 2) return null;
  const lat0 = matches[0].at[1];
  const lon0 = matches[0].at[0];
  const k = Math.cos(lat0 * RAD) * M_PER_DEG;
  const toLocal = (p: LonLat): [number, number] => [(p[0] - lon0) * k, (p[1] - lat0) * M_PER_DEG];
  const toLonLat = ([x, y]: [number, number]): LonLat => [lon0 + x / k, lat0 + y / M_PER_DEG];
  const src = matches.map((m) => [m.px[0], -m.px[1]] as [number, number]); // y up, as the map
  const dst = matches.map((m) => toLocal(m.at));
  const affine = matches.length >= 4;
  const f = affine ? affineFit(src, dst) : similarityFit(src, dst);
  if (!f) return null;
  const apply = (x: number, y: number) => f(x, -y);
  const misses = dst.map(([ex, ey], i) => {
    const [x, y] = f(src[i][0], src[i][1]);
    return Math.hypot(x - ex, y - ey);
  });
  const spare = matches.length - (affine ? 3 : 2);
  const rms = spare > 0 ? Math.sqrt(misses.reduce((s, d) => s + d * d, 0) / spare) : null;
  const o = apply(0, 0);
  const ex = apply(1, 0);
  const ey = apply(0, 1);
  const mPerPx =
    (Math.hypot(ex[0] - o[0], ex[1] - o[1]) + Math.hypot(ey[0] - o[0], ey[1] - o[1])) / 2;
  return {
    kind: affine ? "affine" : "similarity",
    toMap: (x, y) => toLonLat(apply(x, y)),
    corners: [
      toLonLat(apply(0, 0)),
      toLonLat(apply(width, 0)),
      toLonLat(apply(width, height)),
      toLonLat(apply(0, height)),
    ],
    misses: spare > 0 ? misses : misses.map(() => 0),
    rms,
    mPerPx,
  };
}

type Map2 = (x: number, y: number) => [number, number];

/** Least-squares move, turn and scale (complex z = a·w + b). */
function similarityFit(src: [number, number][], dst: [number, number][]): Map2 | null {
  const n = src.length;
  const sx = src.reduce((s, p) => s + p[0], 0) / n;
  const sy = src.reduce((s, p) => s + p[1], 0) / n;
  const dx = dst.reduce((s, p) => s + p[0], 0) / n;
  const dy = dst.reduce((s, p) => s + p[1], 0) / n;
  let re = 0;
  let im = 0;
  let norm = 0;
  for (let i = 0; i < n; i++) {
    const wx = src[i][0] - sx;
    const wy = src[i][1] - sy;
    const zx = dst[i][0] - dx;
    const zy = dst[i][1] - dy;
    // (z)·conj(w)
    re += zx * wx + zy * wy;
    im += zy * wx - zx * wy;
    norm += wx * wx + wy * wy;
  }
  if (norm < 1e-9) return null;
  const a = re / norm;
  const b = im / norm;
  return (x, y) => {
    const u = x - sx;
    const v = y - sy;
    return [a * u - b * v + dx, b * u + a * v + dy];
  };
}

/** Least-squares affine: x' = p·[x, y, 1], y' = q·[x, y, 1]. */
function affineFit(src: [number, number][], dst: [number, number][]): Map2 | null {
  // Normal equations AᵀA p = Aᵀb, with the source centred for conditioning.
  const n = src.length;
  const cx = src.reduce((s, p) => s + p[0], 0) / n;
  const cy = src.reduce((s, p) => s + p[1], 0) / n;
  const ata = [
    [0, 0, 0],
    [0, 0, 0],
    [0, 0, 0],
  ];
  const atx = [0, 0, 0];
  const aty = [0, 0, 0];
  for (let i = 0; i < n; i++) {
    const row = [src[i][0] - cx, src[i][1] - cy, 1];
    for (let r = 0; r < 3; r++) {
      for (let c = 0; c < 3; c++) ata[r][c] += row[r] * row[c];
      atx[r] += row[r] * dst[i][0];
      aty[r] += row[r] * dst[i][1];
    }
  }
  const p = solve3(ata, atx);
  const q = solve3(ata, aty);
  if (!p || !q) return null;
  return (x, y) => {
    const u = x - cx;
    const v = y - cy;
    return [p[0] * u + p[1] * v + p[2], q[0] * u + q[1] * v + q[2]];
  };
}

function solve3(m: number[][], b: number[]): number[] | null {
  const det = (a: number[][]) =>
    a[0][0] * (a[1][1] * a[2][2] - a[1][2] * a[2][1]) -
    a[0][1] * (a[1][0] * a[2][2] - a[1][2] * a[2][0]) +
    a[0][2] * (a[1][0] * a[2][1] - a[1][1] * a[2][0]);
  const d = det(m);
  if (Math.abs(d) < 1e-9) return null; // the matches are in a line
  return [0, 1, 2].map(
    (col) => det(m.map((row, r) => row.map((v, c) => (c === col ? b[r] : v)))) / d,
  );
}
