import type { Block, LandTrees } from "../api/types";
import { eaveHeight, outsideSize } from "../building/plan";
import { atSolarHour, daylightHours, sunDirection } from "./sun";
import type { Box, Crown } from "../terrain/sunhours";

/**
 * Inputs for the sun-hours map from what the 3D view holds: the sun every quarter hour of the
 * day, the canopy map's crowns (shaped as the 3D trees are), and buildings as boxes up to
 * their mean roof height.
 */

export const STEP_H = 0.25;

export function sunsOver(lat: number, lon: number, day: Date) {
  const d = daylightHours(lat, lon, day);
  const [from, to] = d ? [d.sunrise, d.sunset] : [0, 24];
  const out = [];
  for (let h = from + STEP_H / 2; h < to; h += STEP_H) {
    out.push({ dir: sunDirection(lat, lon, atSolarHour(day, lon, h)), hours: STEP_H });
  }
  return out;
}

export function crownsOf(trees: LandTrees | null, ground: (x: number, z: number) => number | null) {
  const out: Crown[] = [];
  for (const [x, z, h, w] of trees?.trees ?? []) {
    const g = ground(x, z);
    if (g == null) continue;
    // As scene/trees.ts shapes them: the crown from its bottom to the top of the tree.
    const cone = h >= 7 && w / h < 0.32;
    const bottom = h * (cone ? 0.15 : h < 5 ? 0.08 : 0.25);
    const half = (h - bottom) / 2;
    out.push({ x, z, cy: g + bottom + half, rx: w, ry: half });
  }
  return out;
}

export function boxesOf(blocks: Block[], ground: (x: number, z: number) => number | null) {
  const out: Box[] = [];
  for (const b of blocks) {
    const p = b.plan;
    if (!p) continue;
    const [x, , z] = b.position;
    const g = ground(x, z);
    if (g == null) continue;
    const pitch = (p.roof.pitch_deg * Math.PI) / 180;
    const span = p.roof.ridge === "x" ? p.depth : p.width;
    const rise =
      p.roof.type === "flat"
        ? 0.3
        : p.roof.type === "shed"
          ? span * Math.tan(pitch)
          : (span / 2) * Math.tan(pitch);
    out.push({
      x,
      z,
      halfW: outsideSize(p).w / 2,
      halfD: outsideSize(p).d / 2,
      rotY: b.rotation_y,
      y0: g - 1,
      // Floor a little above the ground (as the 3D view seats it), walls, half the roof's rise.
      y1: g + 0.3 + eaveHeight(p) + rise / 2,
    });
  }
  return out;
}

/** The sun-hours map as an overlay image on the land grid (row 0 north). */
export function sunHoursImage(hours: Float32Array, n: number, max: number): ImageData {
  const img = new ImageData(n, n);
  // Deep blue (no sun) through teal to warm yellow (the most sun here).
  const stops = [
    [0, [44, 47, 122]],
    [0.35, [36, 134, 160]],
    [0.7, [143, 201, 106]],
    [1, [255, 216, 74]],
  ] as const;
  for (let i = 0; i < n * n; i++) {
    const v = hours[i];
    if (Number.isNaN(v)) continue;
    const t = max > 0 ? v / max : 0;
    let k = 1;
    while (k < stops.length - 1 && t > stops[k][0]) k++;
    const [t0, c0] = stops[k - 1];
    const [t1, c1] = stops[k];
    const f = Math.min(1, Math.max(0, (t - t0) / (t1 - t0)));
    img.data.set([0, 1, 2].map((j) => Math.round(c0[j] + (c1[j] - c0[j]) * f)).concat(165), i * 4);
  }
  return img;
}
