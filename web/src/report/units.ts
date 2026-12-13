import type { FitCheck, SiteFields } from "../api/types";

/**
 * US units first, metric in parentheses. Display only: the sources' own numbers (metres, km,
 * mm, °C) are converted here and never stored or rounded back.
 */

const FT_PER_M = 1 / 0.3048;

/**
 * Metric first ("1,239 m (4,065 ft)") when the person chose metric in Settings; US first
 * otherwise. Both are always shown.
 */
let metricFirst = false;
export function setMetricFirst(on: boolean) {
  metricFirst = on;
}
const pair = (us: string, si: string) => (metricFirst ? `${si} (${us})` : `${us} (${si})`);
const KM_PER_MI = 1.609344;
const MM_PER_IN = 25.4;
const SQFT_PER_M2 = FT_PER_M ** 2;

/** "04-20" → "Apr 20" (NOAA's month-day dates). */
function monthDay(mmdd: string | null): string {
  if (!mmdd) return "none";
  const [m, d] = mmdd.split("-").map(Number);
  return `${"Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ")[m - 1]} ${d}`;
}

export const num = (v: number, digits = 0) =>
  v.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits });

/** Decimals that keep a short distance readable: 0.35, 4.1, 21. */
const distDigits = (v: number) => (v < 1 ? 2 : v < 10 ? 1 : 0);

/** 1239 m → "4,065 ft (1,239 m)". */
export function feet(m: number): string {
  return pair(`${num(m * FT_PER_M)} ft`, `${num(m)} m`);
}

/** A depth the source gives in feet (USGS wells): "225 ft (68.6 m)". */
export function feetFromFt(ft: number): string {
  return pair(`${num(ft)} ft`, `${num(ft * 0.3048, 1)} m`);
}

/** 0.57 km → "0.35 mi (0.57 km)"; 10.6 km → "6.6 mi (10.6 km)". */
export function miles(km: number): string {
  const mi = km / KM_PER_MI;
  // The km keep the source's own precision (no padded zeros), up to 2 decimals.
  const kmText = km.toLocaleString("en-US", {
    maximumFractionDigits: km < 10 ? 2 : km < 100 ? 1 : 0,
  });
  return pair(`${num(mi, distDigits(mi))} mi`, `${kmText} km`);
}

/** 310 mm → "12.2 in (310 mm)". */
export function inches(mm: number): string {
  return pair(`${num(mm / MM_PER_IN, 1)} in`, `${num(mm)} mm`);
}

export const toF = (c: number) => (c * 9) / 5 + 32;

/** 14 °C → "57 °F (14.0 °C)". */
export function degF(c: number): string {
  return pair(`${num(toF(c))} °F`, `${num(c, 1)} °C`);
}

/** A daily low and high: "35 / 67 °F (1.9 / 19.5 °C)". */
export function lowHighF(lowC: number, highC: number): string {
  return pair(`${num(toF(lowC))} / ${num(toF(highC))} °F`, `${num(lowC, 1)} / ${num(highC, 1)} °C`);
}

/** 274,000 L → "72,383 gal (274 m³)". */
export function gallons(litres: number): string {
  return pair(`${num(litres / 3.785411784)} gal`, `${num(litres / 1000, 1)} m³`);
}

/** 162 m² → "1,744 ft² (162 m²)". */
export function squareFeet(m2: number): string {
  return pair(`${num(m2 * SQFT_PER_M2)} ft²`, `${num(m2)} m²`);
}

// A number as the API writes it: 1,000 or 0.5 or 2.
const NUM = String.raw`(\d{1,3}(?:,\d{3})+|\d+)(\.\d+)?`;
const METRIC = new RegExp(String.raw`${NUM}\s?(km|mm|m²)(?![\w²])`, "g");

/**
 * Metric quantities in a sentence from the API, with the US figure put first:
 * "≤ 0.5 km passes" → "≤ 0.31 mi (0.5 km) passes". The source's own number stays, verbatim, in
 * the parentheses. Text that already carries miles or inches is left alone.
 */
export function usFirst(text: string): string {
  if (/\b(mi|in)\s\(/.test(text)) return text;
  return text.replace(METRIC, (whole, int: string, frac: string | undefined, unit: string) => {
    const v = Number(int.replace(/,/g, "") + (frac ?? ""));
    if (!Number.isFinite(v)) return whole;
    if (unit === "km") {
      const mi = v / KM_PER_MI;
      return `${num(mi, distDigits(mi))} mi (${whole})`;
    }
    if (unit === "mm") return `${num(v / MM_PER_IN, 1)} in (${whole})`;
    return `${num(v * SQFT_PER_M2)} ft² (${whole})`;
  });
}

/**
 * A fit check's value for display, US units first. Where the check's number comes straight from
 * one of the site's data fields (rain, the nearest well, road, town, the frost station), it's
 * formatted from that field; otherwise the API's sentence is converted in place.
 */
export function fitValueUS(c: FitCheck, d?: Partial<SiteFields> | null): string {
  if (c.status === "unknown" || !d) return usFirst(c.value);
  switch (c.id) {
    case "rainfall": {
      const v = d.climate_10yr?.value;
      if (v) return `${inches(v.precip_mm_yr)} a year (${v.years})`;
      break;
    }
    case "groundwater": {
      const g = d.groundwater?.value;
      const w = g ? (g.nearest_recent ?? g.nearest[0]) : null;
      if (w) {
        return `${num(w.depth_to_water_ft, 1).replace(/\.0$/, "")} ft at a well ${miles(w.distance_km)} away (measured ${w.measured ?? "on an unknown date"})`;
      }
      break;
    }
    case "road": {
      const v = d.nearby?.value;
      if (v?.road_km != null) {
        return `${miles(v.road_km)} to ${v.road_name || "an unnamed road"} (straight line)`;
      }
      break;
    }
    case "town": {
      const v = d.nearby?.value;
      if (v?.town_km != null && v.town) return `${miles(v.town_km)} to ${v.town}`;
      break;
    }
    case "growing": {
      const v = d.growing?.value;
      if (v?.frost_free_days != null) {
        return `${v.frost_free_days} frost-free days (last frost ~${monthDay(v.last_spring_frost)}, first ~${monthDay(v.first_fall_frost)}) at ${v.station}, ${miles(v.station_km)} away`;
      }
      break;
    }
  }
  return usFirst(c.value);
}
