import type { Block, Climate } from "../api/types";
import { GARDEN_BED_M2 } from "../building/sizes";
import { shapeArea, type LandEdit } from "./edits";

/**
 * Water for lawns and garden beds, month by month: what the plants use (reference
 * evapotranspiration × a crop coefficient, FAO Irrigation and Drainage Paper 56) less the
 * month's rain. All the rain is counted as reaching the roots, so this is the least that has to
 * be added; sprinklers and drip lose some on the way, so the water pumped is more.
 *
 * Crop coefficients, FAO-56 Table 12 (mid-season): turf grass 0.95 cool-season, 0.85
 * warm-season; small vegetables 1.05.
 */

export const KC = { lawnCool: 0.95, lawnWarm: 0.85, vegetables: 1.05 } as const;
export type LawnKind = "cool" | "warm";

export interface Planted {
  lawnM2: number;
  bedsM2: number;
}

/** Lawn from the lawn surfaces; beds from garden surfaces and the garden blocks' beds. */
export function plantedAreas(blocks: Block[], edits: LandEdit[]): Planted {
  let lawn = 0;
  let beds = 0;
  for (const e of edits) {
    if (e.type !== "surface") continue;
    if (e.material === "lawn") lawn += shapeArea(e.shape);
    if (e.material === "garden") beds += shapeArea(e.shape);
  }
  for (const b of blocks) if (b.type === "garden") beds += GARDEN_BED_M2 * (b.scale ?? 1) ** 2;
  return { lawnM2: lawn, bedsM2: beds };
}

export interface GardenWater {
  /** Water to add each month, litres, January first. */
  monthlyL: number[];
  yearL: number;
  /** The month needing most, and its weekly amount, litres. */
  peakMonth: number;
  peakWeekL: number;
}

const DAYS = [31, 28.25, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

export function gardenWater(
  climate: Pick<Climate, "et0_mm_month" | "precip_mm_month"> | null,
  planted: Planted,
  lawn: LawnKind = "cool",
): GardenWater | null {
  const et0 = climate?.et0_mm_month;
  const rain = climate?.precip_mm_month;
  if (!et0 || !rain || et0.length !== 12 || rain.length !== 12) return null;
  const kcLawn = lawn === "cool" ? KC.lawnCool : KC.lawnWarm;
  // mm over a m² is a litre.
  const monthlyL = et0.map(
    (e, m) =>
      Math.max(0, kcLawn * e - rain[m]) * planted.lawnM2 +
      Math.max(0, KC.vegetables * e - rain[m]) * planted.bedsM2,
  );
  const peakMonth = monthlyL.indexOf(Math.max(...monthlyL));
  return {
    monthlyL,
    yearL: monthlyL.reduce((s, v) => s + v, 0),
    peakMonth,
    peakWeekL: (monthlyL[peakMonth] / DAYS[peakMonth]) * 7,
  };
}
