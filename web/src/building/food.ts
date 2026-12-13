import type { GuideAmount, GuideCrop } from "../api/types";

/**
 * The food check: the growing area a household's vegetables take, from MU Extension's planting
 * guide (G6201, Table 1: feet of row per person, the spacing between rows and plants, days to
 * harvest), against the beds and greenhouses on the layout and the site's frost-free season.
 *
 * Area per person = the row a person needs (feet as given; plants, hills, crowns or slips times
 * the in-row spacing) times the distance between rows. The guide's rows are hand-cultivated,
 * with room to walk between them, so beds planted wall to wall need less than this.
 */

const M2_PER_FT2 = 0.09290304;

/** What the household is growing for: eating fresh only, or fresh and put up for the year. */
export type FoodUse = "fresh" | "year";

/** A common mixed garden to start from; the guide lists the rest. */
export const STARTER_CROPS = [
  "Tomato, staked",
  "Pepper",
  "Bean, snap (bush)",
  "Pea",
  "Lettuce, other",
  "Spinach",
  "Kale",
  "Carrot",
  "Beet",
  "Onion, dry",
  "Potato, Irish",
  "Cucumber",
  "Squash, summer",
  "Squash, winter",
  "Sweet corn",
];

/** Feet of row an amount takes, both ends of its range; null where the guide can't say. */
export function rowFeet(a: GuideAmount, plantIn: number | null): [number, number] | null {
  if (a.unit === "feet") return [a.lo, a.hi];
  if (plantIn == null || plantIn <= 0) return null;
  return [(a.lo * plantIn) / 12, (a.hi * plantIn) / 12];
}

/**
 * One person's area for a crop, m² (low, high). For the year it's fresh plus processing; a crop
 * the guide gives no processing amount for counts its fresh amount only.
 */
export function cropAreaM2(c: GuideCrop, use: FoodUse): [number, number] | null {
  if (!c.fresh || c.row_in == null || c.row_in <= 0) return null;
  const parts = use === "year" && c.processing ? [c.fresh, c.processing] : [c.fresh];
  let lo = 0;
  let hi = 0;
  for (const a of parts) {
    const f = rowFeet(a, c.plant_in);
    if (!f) return null;
    lo += f[0] * (c.row_in / 12) * M2_PER_FT2;
    hi += f[1] * (c.row_in / 12) * M2_PER_FT2;
  }
  return [lo, hi];
}

/**
 * Whether a crop ripens in the frost-free season outdoors. Warm-season crops need it all: they
 * fit when even their longest days to harvest do, are short when even their shortest don't, and
 * are tight between. Cool-season crops take light frost and go in before the last one and again
 * for fall, so the frost-free count doesn't bound them; perennials come back each year.
 */
export type SeasonFit = "fits" | "tight" | "short" | "cool" | "perennial" | "unknown";

export function seasonFit(c: GuideCrop, frostFreeDays: number | null): SeasonFit {
  if (c.season === "perennial") return "perennial";
  if (c.season === "cool") return "cool";
  if (frostFreeDays == null || c.days_lo == null || c.days_hi == null) return "unknown";
  if (c.days_hi <= frostFreeDays) return "fits";
  if (c.days_lo > frostFreeDays) return "short";
  return "tight";
}

export interface CropNeed {
  crop: string;
  season: GuideCrop["season"];
  /** The household's area, m², low and high; null where the guide can't size it. */
  areaM2: [number, number] | null;
  fit: SeasonFit;
  days: string | null;
  /** For the year, the guide gives no processing amount: fresh only. */
  freshOnly: boolean;
}

export interface FoodCheck {
  people: number;
  use: FoodUse;
  crops: CropNeed[];
  /** The whole household's area, m², low and high (crops the guide sizes). */
  needM2: [number, number];
  haveM2: number;
  /** enough: the beds cover even the high end; short: not even the low end; else maybe. */
  verdict: "enough" | "maybe" | "short" | "none";
  /** Warm-season crops that won't ripen outdoors in the season (a greenhouse can carry them). */
  shortSeason: string[];
}

export function foodCheck(
  guide: GuideCrop[],
  chosen: string[],
  people: number,
  use: FoodUse,
  haveM2: number,
  frostFreeDays: number | null,
): FoodCheck {
  const picked = new Set(chosen);
  const crops: CropNeed[] = guide
    .filter((c) => picked.has(c.crop))
    .map((c) => {
      const a = cropAreaM2(c, use);
      return {
        crop: c.crop,
        season: c.season,
        areaM2: a ? [a[0] * people, a[1] * people] : null,
        fit: seasonFit(c, frostFreeDays),
        days:
          c.years != null
            ? `${c.years} years`
            : c.days_lo == null
              ? null
              : c.days_lo === c.days_hi
                ? `${c.days_lo} days`
                : `${c.days_lo}–${c.days_hi} days`,
        freshOnly: use === "year" && !c.processing,
      };
    });
  const needM2: [number, number] = [
    crops.reduce((s, c) => s + (c.areaM2?.[0] ?? 0), 0),
    crops.reduce((s, c) => s + (c.areaM2?.[1] ?? 0), 0),
  ];
  const verdict =
    people <= 0 || needM2[1] <= 0
      ? "none"
      : haveM2 >= needM2[1]
        ? "enough"
        : haveM2 < needM2[0]
          ? "short"
          : "maybe";
  return {
    people,
    use,
    crops,
    needM2,
    haveM2,
    verdict,
    shortSeason: crops.filter((c) => c.fit === "short").map((c) => c.crop),
  };
}
