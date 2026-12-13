import { deriveWalls, EXTERIOR_WALL, openingSpan, type BuildingPlan, type Side } from "./plan";

/**
 * Dimension strings for a floor plan, shared by the DXF export and the permit packet. The
 * convention, stated on every drawing that uses them: overall dimensions to the outside face of
 * the exterior walls, chains to the centreline of interior walls and of doors and windows.
 *
 * Each chain runs along one side of the building, a level out from the wall's outside face
 * (level 1 nearest): doors and windows on every side that has them, then interior wall lines
 * and the overall size on the south and east sides. Stops are positions along the side (plan x
 * on the north and south, plan y on the east and west), in metres.
 */

export const DIM_CONVENTION =
  "Overall dimensions to the outside face of exterior walls; chains to the centrelines of interior walls, doors and windows. Room sizes and areas are clear, inside the wall faces.";

export interface DimChain {
  side: Side;
  level: 1 | 2 | 3;
  stops: number[];
  kind: "openings" | "walls" | "overall";
}

export function planDimChains(plan: BuildingPlan): DimChain[] {
  const t = EXTERIOR_WALL / 2;
  const len = (side: Side) => (side === "n" || side === "s" ? plan.width : plan.depth);
  const ends = (side: Side) => [-t, len(side) + t];
  const chains: DimChain[] = [];
  const walls = deriveWalls(plan);
  const wallOf = { n: "ext-n", s: "ext-s", e: "ext-e", w: "ext-w" } as const;
  for (const side of ["n", "e", "s", "w"] as Side[]) {
    const wall = walls.find((w) => w.id === wallOf[side])!;
    const centres = wall.openings.map((o) => wall.from + (o.start + o.end) / 2);
    if (centres.length) {
      chains.push({ side, level: 1, kind: "openings", stops: uniq([...ends(side), ...centres]) });
    }
  }
  for (const side of ["s", "e"] as Side[]) {
    // Interior wall lines that cross this side's direction: vertical walls for the south side.
    const lines = walls
      .filter((w) => !w.exterior && w.orient === (side === "s" ? "v" : "h"))
      .map((w) => w.at);
    if (lines.length) {
      chains.push({ side, level: 2, kind: "walls", stops: uniq([...ends(side), ...lines]) });
    }
    chains.push({ side, level: 3, kind: "overall", stops: ends(side) });
  }
  // Close the gaps: a side with no openings moves its other chains in a level.
  for (const side of ["s", "e"] as Side[]) {
    const mine = chains.filter((c) => c.side === side).sort((a, b) => a.level - b.level);
    mine.forEach((c, i) => (c.level = (i + 1) as 1 | 2 | 3));
  }
  return chains;
}

const uniq = (v: number[]) =>
  [...v]
    .sort((a, b) => a - b)
    .filter((x, i, a) => i === 0 || x - a[i - 1] > 0.005)
    .map((x) => Math.round(x * 1000) / 1000);

/** Where an opening's mark sits: its centre, a little outside the wall (beside interior doors). */
export function markPoint(plan: BuildingPlan, id: string, out = 0.45): [number, number] | null {
  const o = plan.openings.find((x) => x.id === id);
  const span = o && openingSpan(plan, o);
  if (!o || !span) return null;
  const mid = (span.from + span.to) / 2;
  const off = (o.side === "n" || o.side === "w" ? -1 : 1) * (out + EXTERIOR_WALL / 2);
  return span.orient === "h" ? [mid, span.at + off] : [span.at + off, mid];
}

/** Metres to feet and inches, to the nearest inch: 3.85 → 12′-8″, 0.2 → 8″. */
export function ftIn(m: number): string {
  const inches = Math.round(Math.abs(m) / 0.0254);
  const sign = m < 0 ? "-" : "";
  return inches < 12 ? `${sign}${inches}″` : `${sign}${Math.floor(inches / 12)}′-${inches % 12}″`;
}
