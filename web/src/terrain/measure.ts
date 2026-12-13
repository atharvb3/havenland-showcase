import { pathLand, type HeightAt, type LandShape } from "./edits";

/**
 * The measure tool's numbers for points clicked on the land: distance across the map and
 * along the ground, the height change and grade from the first point to the last, the steepest
 * leg, and the area and perimeter of the shape the points enclose (three or more).
 */

export interface Measurement {
  /** Distance on the map (level), m. */
  horizontalM: number;
  /** Distance over the ground, following its rises and falls, m (null off the land). */
  groundM: number | null;
  /** Last point's height less the first's, m. */
  riseM: number | null;
  /** Rise over the level distance between first and last point, %. */
  gradePct: number | null;
  /** The steepest leg's grade, %. */
  steepestPct: number | null;
  /** Area enclosed (closing the last point back to the first), m², and that perimeter. */
  areaM2: number | null;
  perimeterM: number | null;
}

const STEP = 1;

export function measure(points: [number, number][], heightAt: HeightAt): Measurement {
  const legs = points.slice(1).map((p, i) => [points[i], p] as const);
  const horizontalM = legs.reduce((s, [a, b]) => s + Math.hypot(b[0] - a[0], b[1] - a[1]), 0);
  let ground: number | null = 0;
  let steepest: number | null = legs.length ? 0 : null;
  for (const [a, b] of legs) {
    const run = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const n = Math.max(1, Math.ceil(run / STEP));
    let prev = heightAt(a[0], a[1]);
    for (let k = 1; k <= n && ground != null; k++) {
      const t = k / n;
      const h = heightAt(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t);
      if (h == null || prev == null) ground = null;
      else ground += Math.hypot(run / n, h - prev);
      prev = h;
    }
    const ha = heightAt(a[0], a[1]);
    const hb = heightAt(b[0], b[1]);
    if (ha == null || hb == null) steepest = null;
    else if (steepest != null && run > 0)
      steepest = Math.max(steepest, (Math.abs(hb - ha) / run) * 100);
  }
  const first = points[0];
  const last = points[points.length - 1];
  const h0 = first ? heightAt(first[0], first[1]) : null;
  const h1 = last ? heightAt(last[0], last[1]) : null;
  const rise = points.length > 1 && h0 != null && h1 != null ? h1 - h0 : null;
  const span = first && last ? Math.hypot(last[0] - first[0], last[1] - first[1]) : 0;
  let area: number | null = null;
  let perimeter: number | null = null;
  if (points.length >= 3) {
    let twice = 0;
    points.forEach(([x0, z0], i) => {
      const [x1, z1] = points[(i + 1) % points.length];
      twice += x0 * z1 - x1 * z0;
    });
    area = Math.abs(twice) / 2;
    perimeter = horizontalM + Math.hypot(last[0] - first[0], last[1] - first[1]);
  }
  return {
    horizontalM,
    groundM: legs.length ? ground : null,
    riseM: rise,
    gradePct: rise != null && span > 0 ? (rise / span) * 100 : null,
    steepestPct: steepest,
    areaM2: area,
    perimeterM: perimeter,
  };
}

/** The ground along a line, sampled a metre apart: distance along it and height. */
export function lineProfile(shape: LandShape, heightAt: HeightAt) {
  const pts = pathLand(shape);
  const out: { s: number; y: number }[] = [];
  let run = 0;
  for (let i = 0; i + 1 < pts.length; i++) {
    const [ax, az] = pts[i];
    const [bx, bz] = pts[i + 1];
    const len = Math.hypot(bx - ax, bz - az);
    const n = Math.max(1, Math.ceil(len));
    for (let k = i ? 1 : 0; k <= n; k++) {
      const y = heightAt(ax + ((bx - ax) * k) / n, az + ((bz - az) * k) / n);
      if (y != null) out.push({ s: run + (len * k) / n, y });
    }
    run += len;
  }
  return out;
}
