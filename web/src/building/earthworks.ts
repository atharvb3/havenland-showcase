/**
 * Earthworks for a building pad: how much ground would be dug out (cut) and built up (fill) to
 * level the footprint, from the land's elevation grid. The pad is the footprint plus a working
 * margin around it, sampled every STEP metres.
 *
 * Two ways to build on a slope are compared:
 * - a level pad at the footprint's average height, where cut and fill balance (no soil hauled
 *   in or out), and
 * - a raised floor on stem walls or piers, resting at the high point: no digging, and the
 *   walls are as tall as the ground falls.
 */

export interface PadEarthworks {
  /** Pad area including the margin, m². */
  areaM2: number;
  lowM: number;
  highM: number;
  /** Ground fall across the pad, m. */
  reliefM: number;
  /** Balanced pad: cut and fill volumes, m³ (equal, give or take sampling). */
  cutM3: number;
  fillM3: number;
  /** Deepest cut and fill on the balanced pad, m. */
  maxCutM: number;
  maxFillM: number;
}

const STEP = 0.5;

export function padEarthworks(
  heightAt: (x: number, z: number) => number | null,
  x: number,
  z: number,
  rotY: number,
  width: number,
  depth: number,
  margin = 1.5,
): PadEarthworks | null {
  const hw = width / 2 + margin;
  const hd = depth / 2 + margin;
  const c = Math.cos(rotY);
  const s = Math.sin(rotY);
  const nx = Math.max(2, Math.round((2 * hw) / STEP));
  const nz = Math.max(2, Math.round((2 * hd) / STEP));
  const cellArea = ((2 * hw) / nx) * ((2 * hd) / nz);
  const hs: number[] = [];
  for (let i = 0; i < nx; i++) {
    for (let j = 0; j < nz; j++) {
      // Cell centres in the building's own axes, turned into the land frame.
      const lx = -hw + ((i + 0.5) * 2 * hw) / nx;
      const lz = -hd + ((j + 0.5) * 2 * hd) / nz;
      const h = heightAt(x + lx * c + lz * s, z - lx * s + lz * c);
      if (h == null) return null; // part of the pad is off the land
      hs.push(h);
    }
  }
  const mean = hs.reduce((a, b) => a + b, 0) / hs.length;
  let cut = 0;
  let fill = 0;
  let lo = Infinity;
  let hi = -Infinity;
  for (const h of hs) {
    if (h > mean) cut += (h - mean) * cellArea;
    else fill += (mean - h) * cellArea;
    lo = Math.min(lo, h);
    hi = Math.max(hi, h);
  }
  return {
    areaM2: hs.length * cellArea,
    lowM: lo,
    highM: hi,
    reliefM: hi - lo,
    cutM3: cut,
    fillM3: fill,
    maxCutM: hi - mean,
    maxFillM: mean - lo,
  };
}
