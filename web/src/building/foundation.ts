import type { BuildingPlan } from "./plan";

/**
 * A foundation plan's layout: the sill plate's anchor bolts round the outside walls, per IRC
 * R403.1.6 (½ in bolts no more than 6 ft apart, and within 12 in of each plate end: here each
 * corner), on the walls' centre line. Plan metres, x east and y south of the footprint's
 * north-west wall-centre corner, as the floor plan.
 */
export const BOLT = { maxSpacingM: 1.829, fromEndM: 0.305 } as const;

export function anchorBolts(plan: BuildingPlan): [number, number][] {
  const W = plan.width;
  const D = plan.depth;
  const out: [number, number][] = [];
  const edge = (a: [number, number], b: [number, number]) => {
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const span = len - 2 * BOLT.fromEndM;
    if (span <= 0) return;
    const n = Math.ceil(span / BOLT.maxSpacingM - 1e-9);
    for (let i = 0; i <= n; i++) {
      const t = (BOLT.fromEndM + (span * i) / n) / len;
      out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
    }
  };
  edge([0, 0], [W, 0]);
  edge([W, 0], [W, D]);
  edge([W, D], [0, D]);
  edge([0, D], [0, 0]);
  return out;
}

/** The perimeter footing's outline, centred under the outside walls' centre line, m. */
export function footingRing(plan: BuildingPlan, widthM: number) {
  const h = widthM / 2;
  return {
    outer: { x0: -h, y0: -h, x1: plan.width + h, y1: plan.depth + h },
    inner: { x0: h, y0: h, x1: plan.width - h, y1: plan.depth - h },
  };
}
