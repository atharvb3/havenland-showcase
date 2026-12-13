import { inside, type LandShape } from "./edits";

/**
 * Thinning trees for fire safety: inside an area, keep the tallest trees and take out any whose
 * crown comes within `gapM` of a kept tree's crown, so fire can't run from crown to crown.
 * CAL FIRE's defensible-space guidance spaces crowns 10 ft apart on flat to gentle ground
 * (under 20 %), 20 ft on 20-40 %, and 30 ft on steeper slopes.
 *
 * Trees are [x, z, height, crown radius] in the land frame, as the canopy data gives them.
 */

export const CROWN_GAP_FT = [
  { ft: 10, label: "10 ft (slopes under 20 %)" },
  { ft: 20, label: "20 ft (20–40 %)" },
  { ft: 30, label: "30 ft (over 40 %)" },
] as const;

export type Tree = [number, number, number, number];

/** The trees to take out, by index into `trees`. */
export function thinTrees(trees: readonly Tree[], shape: LandShape, gapM: number): Set<number> {
  const inArea = trees
    .map((t, i) => ({ t, i }))
    .filter(({ t }) => inside(shape, t[0], t[1]))
    .sort((a, b) => b.t[2] - a.t[2]);
  const kept: Tree[] = [];
  const out = new Set<number>();
  for (const { t, i } of inArea) {
    const tooClose = kept.some((k) => Math.hypot(k[0] - t[0], k[1] - t[1]) - k[3] - t[3] < gapM);
    if (tooClose) out.add(i);
    else kept.push(t);
  }
  return out;
}

/** The key a tree is known by in a clearing (its trunk's position). */
export const treeKey = (x: number, z: number) => `${x}|${z}`;
