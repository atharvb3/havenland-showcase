import type { Block } from "../api/types";
import { EXTERIOR_WALL, type BuildingPlan } from "./plan";
import { roofArea } from "./systems";

/**
 * Rain off the roofs, from the gutter to the tank.
 *
 * Gutters run along every eave: a gable's two long sides, a shed's low side, all round a hip or
 * flat roof; each eave is the wall's outside length plus the overhang at both ends.
 * Downspouts: one for every 40 ft (12.2 m) of gutter and at least one per run, a common rule of
 * thumb (sizing them to the rain's intensity is the gutter maker's table).
 *
 * The tank: monthly rain off the roofs against an even monthly use, run through the sequent-peak
 * method (Rippl's mass curve): the storage is the deepest the running shortfall goes, over two
 * years so a dry spell that wraps round the new year counts. If the roofs catch less than the
 * use over a year, no tank meets it; the tank that would hold every drop for an even use of
 * what the roofs do catch is given instead.
 */

export const DOWNSPOUT_EVERY_M = 12.2;

export interface Gutters {
  runs: number;
  lengthM: number;
  downspouts: number;
}

export function gutters(plan: BuildingPlan): Gutters {
  const { type, ridge, overhang } = plan.roof;
  const w = plan.width + EXTERIOR_WALL + 2 * overhang;
  const d = plan.depth + EXTERIOR_WALL + 2 * overhang;
  // Along the ridge: the eaves either side of a gable; across it, the gable ends (no gutter).
  const along = ridge === "x" ? w : d;
  const across = ridge === "x" ? d : w;
  const lengths =
    type === "gable" ? [along, along] : type === "shed" ? [along] : [along, along, across, across];
  return {
    runs: lengths.length,
    lengthM: lengths.reduce((s, l) => s + l, 0),
    downspouts: lengths.reduce((n, l) => n + Math.max(1, Math.ceil(l / DOWNSPOUT_EVERY_M)), 0),
  };
}

export function layoutGutters(blocks: Block[]): Gutters {
  const all = blocks.flatMap((b) => (b.plan && !b.existing ? [gutters(b.plan)] : []));
  return {
    runs: all.reduce((s, g) => s + g.runs, 0),
    lengthM: all.reduce((s, g) => s + g.lengthM, 0),
    downspouts: all.reduce((s, g) => s + g.downspouts, 0),
  };
}

export interface Storage {
  /** Rain off the roofs each month, litres, January first. */
  supplyL: number[];
  /** The tank that meets the whole use (null when the roofs catch less than it over a year). */
  meetsUseL: number | null;
  /** Share of the use the roofs can supply over a year (capped at 1). */
  share: number;
  /** The tank that stores every drop for an even use of what the roofs catch, litres. */
  allRainL: number;
}

/** Sequent peak over two years: the deepest the running shortfall goes. */
function sequentPeak(supply: number[], use: number): number {
  let k = 0;
  let max = 0;
  for (let i = 0; i < 24; i++) {
    k = Math.max(0, k + use - supply[i % 12]);
    max = Math.max(max, k);
  }
  return max;
}

export function storageNeeded(
  blocks: Block[],
  monthlyRainMm: number[] | null,
  runoff: number,
  needLYear: number,
): Storage | null {
  if (!monthlyRainMm || monthlyRainMm.length !== 12) return null;
  const roofM2 = blocks.reduce((s, b) => s + roofArea(b), 0);
  const supplyL = monthlyRainMm.map((mm) => roofM2 * mm * runoff);
  const year = supplyL.reduce((s, v) => s + v, 0);
  if (year <= 0) return null;
  const use = needLYear / 12;
  return {
    supplyL,
    meetsUseL: needLYear > 0 && year >= needLYear ? sequentPeak(supplyL, use) : null,
    share: needLYear > 0 ? Math.min(1, year / needLYear) : 1,
    allRainL: sequentPeak(supplyL, year / 12),
  };
}
