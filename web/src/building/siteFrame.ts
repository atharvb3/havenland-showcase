import type { Block } from "../api/types";
import { buildingFootprint, buildingToLine } from "./setbacks";

type Pt = [number, number];

/** A view of the land frame: west, north (z min), east, south (z max), in metres. */
export type Frame = [number, number, number, number];

/** How far out the site plan reaches to show a building's nearest property line. */
export const LINE_IN_VIEW_M = 150;

/** The extent of some land-frame points, padded. */
export function frameOf(pts: Pt[], pad: number): Frame {
  if (!pts.length) pts = [[0, 0]];
  const xs = pts.map((p) => p[0]);
  const zs = pts.map((p) => p[1]);
  return [
    Math.min(...xs) - pad,
    Math.min(...zs) - pad,
    Math.max(...xs) + pad,
    Math.max(...zs) + pad,
  ];
}

/**
 * The site plan's detail view: the placed blocks and 25 m around, reaching out to each
 * building's nearest point on the property line when that's within LINE_IN_VIEW_M, so the line
 * and its dimension are drawn at scale (a farther line stays on the key plan). With nothing
 * placed, the whole parcel.
 */
export function siteDetailFrame(blocks: Block[], boundary: Pt[] | null): Frame {
  if (!blocks.length) return frameOf(boundary ?? [], 10);
  const f = frameOf(
    blocks.map((b): Pt => [b.position[0], b.position[2]]),
    25,
  );
  if (!boundary) return f;
  // The line needs only a little margin past it, not the blocks' 25 m.
  const lines: Pt[] = [];
  for (const b of blocks) {
    if (!b.plan) continue;
    const gap = buildingToLine(buildingFootprint(b), boundary);
    if (gap && gap.d <= LINE_IN_VIEW_M) lines.push(gap.to);
  }
  if (!lines.length) return f;
  const l = frameOf(lines, 8);
  return [Math.min(f[0], l[0]), Math.min(f[1], l[1]), Math.max(f[2], l[2]), Math.max(f[3], l[3])];
}

/** Whether a point lies inside a frame. */
export function inFrame(f: Frame, [x, z]: Pt): boolean {
  return x >= f[0] && x <= f[2] && z >= f[1] && z <= f[3];
}
