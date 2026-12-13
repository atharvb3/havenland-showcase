import type { SiteFields } from "../api/types";

/**
 * Best and worst across compared sites, only on rows where "better" isn't a matter of taste
 * (a lower price per acre, shallower water). Ties share the mark; a row with fewer than two
 * known values, or all equal, gets none.
 */

export type Mark = "best" | "worst" | null;
export type Better = "lower" | "higher";

export function markExtremes(values: (number | null | undefined)[], better: Better): Mark[] {
  const known = values.filter((v): v is number => v != null && Number.isFinite(v));
  if (known.length < 2) return values.map(() => null);
  const lo = Math.min(...known);
  const hi = Math.max(...known);
  if (lo === hi) return values.map(() => null);
  const [best, worst] = better === "lower" ? [lo, hi] : [hi, lo];
  return values.map((v) => (v == null ? null : v === best ? "best" : v === worst ? "worst" : null));
}

/** The words shown beside a marked value (text, not only colour). */
export function markWords(mark: Mark, better: Better): string {
  if (!mark) return "";
  if (better === "lower") return mark === "best" ? "lowest" : "highest";
  return mark === "best" ? "highest" : "lowest";
}

/** Site-data rows (by their report label) where one direction is plainly better. */
export const NUMERIC_ROWS: Record<
  string,
  { better: Better; get: (d: SiteFields) => number | null }
> = {
  "10 kW solar yield": { better: "higher", get: (d) => d.solar_10kw.value?.annual_kwh ?? null },
  "Groundwater (nearest well)": {
    better: "lower",
    get: (d) => d.groundwater.value?.nearest[0]?.depth_to_water_ft ?? null,
  },
  "Wildfire, chance a year": {
    better: "lower",
    get: (d) => d.hazards.value?.burn_probability ?? null,
  },
  "Frost-free days": { better: "higher", get: (d) => d.growing.value?.frost_free_days ?? null },
};
