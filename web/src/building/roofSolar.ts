import type { BuildingPlan } from "./plan";
import { faceArea, roofFaces, type P3 } from "./roof";

/**
 * Solar panels on the roof, face by face: each face's tilt and the way it faces (after the
 * building's turn), and how many panels fit on it in rows, kept a setback in from its edges.
 * The panel is a typical residential module (1.13 × 1.72 m, 400 W), a design choice; the fire
 * code's roof pathways (IFC 1205) come with the rules layer, so the setback is the person's.
 * Faces turned away from the sun aren't filled.
 */

export const PANEL = { w: 1.134, h: 1.722, kw: 0.4, gap: 0.02 } as const;

export interface FaceSolar {
  face: number;
  tiltDeg: number;
  /** Degrees clockwise from north. */
  azimuthDeg: number;
  areaM2: number;
  panels: number;
  kw: number;
  /** Faces the sun well enough to fill (within 100° of the equator, or nearly flat). */
  sunny: boolean;
}

type V = [number, number, number];
const sub = (a: P3, b: P3): V => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: V, b: V): V => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const dot = (a: V, b: V) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = (a: V): V => {
  const l = Math.hypot(...a) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};

function inside(poly: [number, number][], x: number, y: number) {
  let hit = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hit = !hit;
  }
  return hit;
}
function edgeDist(poly: [number, number][], x: number, y: number) {
  let d = Infinity;
  for (let i = 0; i < poly.length; i++) {
    const [ax, ay] = poly[i];
    const [bx, by] = poly[(i + 1) % poly.length];
    const dx = bx - ax;
    const dy = by - ay;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
    d = Math.min(d, Math.hypot(x - ax - dx * t, y - ay - dy * t));
  }
  return d;
}

/** Panels in rows across a face (in its own plane), each corner `setback` in from every edge. */
function fit(face: P3[], n: V, setback: number): number {
  // In the face's plane: u level along it, v straight up the slope.
  const flat = Math.abs(n[1]) > 0.999;
  const u = flat ? ([1, 0, 0] as V) : unit(cross([0, 1, 0], n));
  const v = unit(cross(n, u));
  const o = face[0];
  const poly = face.map((p) => {
    const d = sub(p, o);
    return [dot(d, u), dot(d, v)] as [number, number];
  });
  const xs = poly.map((p) => p[0]);
  const ys = poly.map((p) => p[1]);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const pw = PANEL.w + PANEL.gap;
  const ph = PANEL.h + PANEL.gap;
  let count = 0;
  for (let y = y0 + setback; y + PANEL.h <= y1 - setback + 1e-9; y += ph) {
    for (let x = x0 + setback; x + PANEL.w <= x1 - setback + 1e-9; x += pw) {
      const corners: [number, number][] = [
        [x, y],
        [x + PANEL.w, y],
        [x + PANEL.w, y + PANEL.h],
        [x, y + PANEL.h],
      ];
      if (
        corners.every(
          ([cx, cy]) => inside(poly, cx, cy) && edgeDist(poly, cx, cy) >= setback - 1e-9,
        )
      )
        count++;
    }
  }
  return count;
}

export function roofSolar(plan: BuildingPlan, rotY: number, lat: number, setback = 0.45): FaceSolar[] {
  const c = Math.cos(rotY);
  const s = Math.sin(rotY);
  const towardEquator = lat >= 0 ? 180 : 0;
  return roofFaces(plan).map((face, i) => {
    let n = unit(cross(sub(face[1], face[0]), sub(face[2], face[0])));
    if (n[1] < 0) n = [-n[0], -n[1], -n[2]];
    const tilt = (Math.acos(Math.min(1, n[1])) * 180) / Math.PI;
    // The normal's level part, turned with the building into the land frame (x east, z south).
    const east = n[0] * c + n[2] * s;
    const south = -n[0] * s + n[2] * c;
    const az = tilt < 1 ? towardEquator : ((Math.atan2(east, -south) * 180) / Math.PI + 360) % 360;
    let off = Math.abs(az - towardEquator) % 360;
    if (off > 180) off = 360 - off;
    const sunny = tilt < 10 || off <= 100;
    const panels = sunny ? fit(face, n, setback) : 0;
    return { face: i, tiltDeg: tilt, azimuthDeg: az, areaM2: faceArea(face), panels, kw: panels * PANEL.kw, sunny };
  });
} // prettier-ignore
