import polygonClipping from "polygon-clipping";
import type { LonLat } from "./geometry";

/**
 * Joining two neighbouring parcels into one boundary, for a listing that spans several. County
 * outlines share their edges, but each is simplified on its own, so a common edge can be off by
 * a few centimetres: each ring's corners within SNAP_M of the other's edges are moved onto them
 * first, and slivers the union leaves inside (under SLIVER_SHARE of the area) are filled.
 */

export const SNAP_M = 1;
export const SLIVER_SHARE = 0.01;
const MAX_POINTS = 500; // the API's limit for a boundary (api/app/parcel.py)

export type JoinResult =
  { ok: true; ring: LonLat[]; filledM2: number } | { ok: false; reason: string };

/** The two parcels as one outline, or why they can't be one. */
export function joinRings(a: LonLat[], b: LonLat[]): JoinResult {
  const lat0 = (a[0][1] + b[0][1]) / 2;
  const kx = 111_320 * Math.cos((lat0 * Math.PI) / 180);
  const toM = ([lon, lat]: LonLat): [number, number] => [lon * kx, lat * 111_320];
  const toLL = ([x, y]: [number, number]): LonLat => [x / kx, y / 111_320];
  const am = a.map(toM);
  const bm = b.map(toM);
  const sa = snap(am, bm);
  const sb = snap(bm, sa);
  const result = polygonClipping.union([close(sa)], [close(sb)]);
  if (result.length !== 1) {
    return {
      ok: false,
      reason: "These parcels don't share a boundary, so they can't be one outline.",
    };
  }
  const [outer, ...holes] = result[0];
  const total = Math.abs(shoelace(outer));
  const holeArea = holes.reduce((s, h) => s + Math.abs(shoelace(h)), 0);
  if (holeArea > SLIVER_SHARE * total) {
    return {
      ok: false,
      reason: "Joined, these parcels would surround land that's in neither of them.",
    };
  }
  const ring = dedupe(outer.slice(0, -1).map((p) => toLL(p as [number, number])));
  if (ring.length > MAX_POINTS) {
    return { ok: false, reason: "The joined outline has too many corners for a boundary." };
  }
  return { ok: true, ring, filledM2: holeArea };
}

/** Move each corner of `ring` lying within SNAP_M of an edge of `other` onto that edge. */
function snap(ring: [number, number][], other: [number, number][]): [number, number][] {
  return ring.map((p) => {
    let best: [number, number] = p;
    let bestD = SNAP_M;
    for (let i = 0; i < other.length; i++) {
      const q = closest(p, other[i], other[(i + 1) % other.length]);
      const d = Math.hypot(q[0] - p[0], q[1] - p[1]);
      if (d < bestD) [best, bestD] = [q, d];
    }
    return best;
  });
}

function closest(p: [number, number], a: [number, number], b: [number, number]): [number, number] {
  const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
  const len2 = dx * dx + dy * dy || 1e-12;
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len2));
  return [a[0] + t * dx, a[1] + t * dy];
}

function close(ring: [number, number][]): [number, number][] {
  return [...ring, ring[0]];
}

function shoelace(ring: [number, number][] | number[][]): number {
  let s = 0;
  for (let i = 0; i < ring.length - 1; i++) {
    s += ring[i][0] * ring[i + 1][1] - ring[i + 1][0] * ring[i][1];
  }
  return s / 2;
}

/** Drop repeated corners and ones on a straight line (a shared edge's ends leave both). */
function dedupe(ring: LonLat[]): LonLat[] {
  const out = ring.filter((p, i) => {
    const q = ring[(i + ring.length - 1) % ring.length];
    return p[0] !== q[0] || p[1] !== q[1];
  });
  return out.filter((p, i) => {
    const prev = out[(i + out.length - 1) % out.length];
    const next = out[(i + 1) % out.length];
    const cross = (p[0] - prev[0]) * (next[1] - prev[1]) - (p[1] - prev[1]) * (next[0] - prev[0]);
    const scale = Math.hypot(next[0] - prev[0], next[1] - prev[1]) || 1;
    return Math.abs(cross) / scale > 1e-9;
  });
}
