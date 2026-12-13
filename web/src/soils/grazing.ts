import type { SoilComponent } from "../api/types";

/**
 * How much grazing the land under a point gives, by the NRCS National Range and Pasture Handbook
 * (190-645-H, 2022):
 *
 * - An animal unit (a 1,000 lb cow, with or without a calf) eats 30 lb of air-dry forage a day
 *   (Subpart H), so an animal-unit month (AUM) is 30 × 30.4 = 912 lb.
 * - Continuous grazing harvests about 25% of a range's plant production (the glossary's harvest
 *   efficiency, Subpart N); the rest is left for the plants, trampling, wildlife and waste.
 * - Range: the soil survey's total annual production (lb/acre), or the ecological site's
 *   reference community production where the survey has none, × 25% ÷ 912 lb.
 * - Pasture: the soil survey's own yield in AUM per acre (a high level of management).
 *
 * The map unit's components are weighted by their share. Two numbers, never mixed: what the land
 * gives as native range, and what it gives as managed pasture.
 */
export const AUM_LB = 30 * 30.4;
export const RANGE_HARVEST = 0.25;
/** NRPH Table H-12 animal-unit equivalents. */
export const ANIMAL_UNITS: [string, number][] = [
  ["cow with calf", 1],
  ["horse", 1.25],
  ["yearling steer or heifer", 0.6],
  ["sheep (ewe)", 0.2],
  ["goat (doe)", 0.15],
];

export interface GrazingNumber {
  /** Animal-unit months per acre a year (normal year). */
  aum: number;
  /** In an unfavourable and a favourable year, when every component that counts gives them. */
  low: number | null;
  high: number | null;
  /** Share of the map unit the number covers, %. */
  coveredPct: number;
  /** Where the numbers came from: "soil survey", "ecological site", or both. */
  from: string[];
}

export interface Grazing {
  range: GrazingNumber | null;
  pasture: (GrazingNumber & { crops: string[] }) | null;
}

function weigh(parts: { pct: number; r: number; l: number | null; h: number | null }[]): Omit<GrazingNumber, "from"> | null {
  const total = parts.reduce((s, p) => s + p.pct, 0);
  if (!parts.length || total <= 0) return null;
  const avg = (k: "r" | "l" | "h") =>
    parts.every((p) => p[k] != null) ? parts.reduce((s, p) => s + (p[k] as number) * p.pct, 0) / total : null;
  return { aum: avg("r")!, low: avg("l"), high: avg("h"), coveredPct: total };
} // prettier-ignore

const toAum = (lb: number | null | undefined) =>
  lb == null ? null : (lb * RANGE_HARVEST) / AUM_LB;

export function grazing(components: SoilComponent[] | null | undefined): Grazing {
  const range: { pct: number; r: number; l: number | null; h: number | null }[] = [];
  const pasture: { pct: number; r: number; l: number | null; h: number | null }[] = [];
  const rangeFrom = new Set<string>();
  const crops = new Set<string>();
  for (const c of components ?? []) {
    const pct = c.pct_of_map_unit ?? 0;
    if (pct <= 0) continue;
    if (c.range_prod != null && c.range_prod > 0) {
      range.push({ pct, r: toAum(c.range_prod)!, l: toAum(c.range_prod_low), h: toAum(c.range_prod_high) });
      rangeFrom.add("soil survey");
    } else if (c.ecosite_prod != null && c.ecosite_prod > 0) {
      range.push({ pct, r: toAum(c.ecosite_prod)!, l: toAum(c.ecosite_prod_low), h: toAum(c.ecosite_prod_high) });
      rangeFrom.add("ecological site");
    }
    if (c.pasture_aum != null && c.pasture_aum > 0) {
      pasture.push({ pct, r: c.pasture_aum, l: c.pasture_aum_low ?? null, h: c.pasture_aum_high ?? null });
      if (c.pasture_crop) crops.add(c.pasture_crop.toLowerCase());
    }
  }
  const r = weigh(range);
  const p = weigh(pasture);
  return {
    range: r ? { ...r, from: [...rangeFrom] } : null,
    pasture: p ? { ...p, from: ["soil survey"], crops: [...crops] } : null,
  };
} // prettier-ignore

/** Acres one animal unit needs for a whole year at this many AUM per acre. */
export const acresPerAnimalYear = (aum: number) => 12 / aum;
