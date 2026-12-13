import { contourLines, type Contours } from "./contours";
import { editBounds, editedHeightAt, shapesGround, type HeightAt, type LandEdit } from "./edits";

/**
 * What a grading plan sheet draws: the ground's contours as they are (existing) and as the
 * edits leave it (proposed), and where it's cut or filled, over a square framing every edit
 * that moves earth. Contours are in feet (US plan sheets), at an interval that suits the
 * relief: 1, 2, 5 or 10 ft. Heights are elevations: the land grid's heights plus `datumM`.
 */

export interface GradingPlan {
  /** The square drawn, [x0, z0, x1, z1] in the land frame (m). */
  frame: [number, number, number, number];
  /** Grid points per side, and the spacing between them (m). */
  n: number;
  cell: number;
  intervalFt: number;
  /** Segments in the land frame: [x0, ftElev, z0, x1, ftElev, z1, ...]. */
  existing: Contours;
  proposed: Contours;
  /** Proposed less existing, m, row by row from the north edge (n × n). */
  change: Float32Array;
  maxCutM: number;
  maxFillM: number;
}

const FT = 3.28084;

/** Whether a layout has a grading sheet: it moves earth and the land grid is loaded. */
export const hasGrading = (edits: readonly LandEdit[], base: HeightAt | null) =>
  !!base && edits.some(shapesGround);

/** The square framing every earth-moving edit, with `pad` metres around. */
export function gradingFrame(
  base: HeightAt,
  edits: readonly LandEdit[],
  pad = 8,
): [number, number, number, number] | null {
  const moving = edits.filter(shapesGround);
  if (!moving.length) return null;
  let [x0, z0, x1, z1] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const e of moving) {
    const [a, b, c, d] = editBounds(e, base);
    x0 = Math.min(x0, a);
    z0 = Math.min(z0, b);
    x1 = Math.max(x1, c);
    z1 = Math.max(z1, d);
  }
  const half = Math.max(x1 - x0, z1 - z0) / 2 + pad;
  const cx = (x0 + x1) / 2;
  const cz = (z0 + z1) / 2;
  return [cx - half, cz - half, cx + half, cz + half];
}

/** Null when there's nothing to grade or part of the frame is off the land grid. */
export function gradingPlan(
  base: HeightAt,
  edits: readonly LandEdit[],
  datumM: number,
  n = 121,
  frame = gradingFrame(base, edits),
): GradingPlan | null {
  if (!frame) return null;
  const after = editedHeightAt(base, edits);
  const [x0, z0, x1] = frame;
  const r = (x1 - x0) / 2;
  const cell = (2 * r) / (n - 1);
  const before = new Float32Array(n * n);
  const proposed = new Float32Array(n * n);
  const change = new Float32Array(n * n);
  let lo = Infinity;
  let hi = -Infinity;
  let maxCut = 0;
  let maxFill = 0;
  for (let row = 0; row < n; row++) {
    for (let col = 0; col < n; col++) {
      const x = x0 + col * cell;
      const z = z0 + row * cell;
      const h0 = base(x, z);
      const h1 = after(x, z);
      if (h0 == null || h1 == null) return null;
      const i = row * n + col;
      before[i] = (h0 + datumM) * FT;
      proposed[i] = (h1 + datumM) * FT;
      change[i] = h1 - h0;
      maxCut = Math.max(maxCut, h0 - h1);
      maxFill = Math.max(maxFill, h1 - h0);
      lo = Math.min(lo, before[i], proposed[i]);
      hi = Math.max(hi, before[i], proposed[i]);
    }
  }
  const relief = hi - lo;
  const intervalFt = [1, 2, 5, 10].find((s) => relief / s <= 40) ?? 20;
  // contourLines works on a square centred on the origin: shift the segments into place.
  const shift = (c: Contours): Contours => {
    const move = (a: Float32Array) => {
      const out = new Float32Array(a.length);
      for (let i = 0; i < a.length; i += 3) {
        out[i] = a[i] + x0 + r;
        out[i + 1] = a[i + 1];
        out[i + 2] = a[i + 2] + z0 + r;
      }
      return out;
    };
    return { interval: c.interval, minor: move(c.minor), index: move(c.index) };
  };
  return {
    frame,
    n,
    cell,
    intervalFt,
    existing: shift(contourLines(before, n, r, intervalFt)),
    proposed: shift(contourLines(proposed, n, r, intervalFt)),
    change,
    maxCutM: maxCut,
    maxFillM: maxFill,
  };
}
