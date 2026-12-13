import type { ClimateDecade, FutureClimate, SiteFields, Sourced } from "../api/types";
import { floodShort } from "./flood";
import { feet, feetFromFt, lowHighF, miles } from "./units";

/**
 * Site data as labelled rows (for the land report and the site comparison): every value
 * formatted with its unit, every missing value "unknown" with the reason, every row tied to
 * the source and date it came from.
 */

export interface Row {
  section: string;
  label: string;
  value: string;
  known: boolean;
  source: string;
  retrieved: string;
}

export type SiteData = SiteFields;

/**
 * A projection in one line: "26 (2010s) → 38 (2050s) → 46 (2080s), lower emissions; 48 by
 * the 2050s on a very high path · Upper Verde watershed".
 */
export function trend(
  v: FutureClimate,
  get: (d: ClimateDecade) => number | null,
  digits: number,
): string | null {
  const vals = v.ssp245.map(get);
  if (vals.some((x) => x == null)) return null;
  const path = v.ssp245.map((d, i) => `${n(vals[i]!, digits)} (${d.decade}s)`).join(" → ");
  const hi = get(v.ssp585[1]);
  return `${path}, lower emissions${hi == null ? "" : `; ${n(hi, digits)} by the 2050s on a very high path`} · ${v.area}`;
}

/** "04-20" -> "Apr 20" (NOAA's month-day dates). */
export function monthDay(mmdd: string | null): string {
  if (!mmdd) return "none";
  const [m, d] = mmdd.split("-").map(Number);
  return `${"Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ")[m - 1]} ${d}`;
}

const n = (v: number, digits = 0) =>
  v.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits });

const day = (iso: string) => (iso ? iso.slice(0, 10) : "");

/** A formatter's way to say a value is unknown for a stated reason (not just "no value"). */
export interface Unknown {
  unknown: string;
}

/** The counts in words, for screen readers: "3 pass, 2 watch, 1 fail, 1 unknown". */
export function fitCounts(u: {
  passes: number;
  watches: number;
  fails: number;
  unknowns: number;
}): string {
  return `${u.passes} pass, ${u.watches} watch, ${u.fails} fail, ${u.unknowns} unknown`;
}

/**
 * A source's note with any cut-off tail dropped: "Overpass unavailable: ." (an error with no
 * message) reads "Overpass unavailable.", and a dangling ":" at the end goes.
 */
export function tidyNote(note: string): string {
  return note
    .replace(/\s*:\s*(?=\.|$)/g, "")
    .replace(/\s{2,}/g, " ")
    .trim();
}

/**
 * Why roads or water are missing from a nearby answer: the lookup failed (the note says so),
 * or OSM has none within the search radius.
 */
export function nearbyGap(note: string | null | undefined, what: string): Unknown {
  const failed = note && tidyNote(note).match(/^Roads and water unknown: ([^.]*)/);
  return { unknown: failed ? failed[1] : `no mapped ${what} within the search radius` };
}

/** Why the flood zone is unknown: FEMA's map didn't answer (retry), or it has no map here. */
export function floodGap(note: string | null | undefined): Unknown {
  const t = note ? tidyNote(note) : "";
  const failed = t.match(/Flood maps unavailable \(([^)]*)\)/);
  if (failed) return { unknown: `FEMA's flood map didn't answer (${failed[1]}): reload to retry` };
  if (/No FEMA flood map here/.test(t))
    return { unknown: "no FEMA flood map here (an unmapped area, or outside the US)" };
  return { unknown: "not in FEMA's answer" };
}

function row<T>(
  section: string,
  label: string,
  s: Sourced<T> | undefined,
  format: (v: NonNullable<T>) => string | Unknown | null,
): Row {
  if (!s) {
    return {
      section,
      label,
      value: "unknown (not loaded)",
      known: false,
      source: "",
      retrieved: "",
    };
  }
  const v = s.value;
  const out = v == null ? null : format(v as NonNullable<T>);
  const text = typeof out === "string" ? out : null;
  // The whole field missing: say why (the source's note). One item missing from an answer:
  // the formatter's reason, or the source simply has no value for it here.
  const missing =
    v == null
      ? `unknown${s.note ? ` (${tidyNote(s.note)})` : ""}`
      : `unknown (${out && typeof out === "object" ? out.unknown : "the source has no value here"})`;
  return {
    section,
    label,
    value: text ?? missing,
    known: text != null,
    source: s.source,
    retrieved: day(s.retrieved_at),
  };
}

export function siteRows(d: Partial<SiteData>): Row[] {
  const mainSoil = (s: SiteData["soil"]["value"]) =>
    s && s.length
      ? [...s].sort((a, b) => (b.pct_of_map_unit ?? 0) - (a.pct_of_map_unit ?? 0))[0]
      : null;
  return [
    row("Terrain", "Elevation", d.elevation_m, (v) => feet(v)),
    row("Terrain", "Slope", d.slope, (v) => `${n(v.mean_deg, 1)}° mean, ${n(v.max_deg, 1)}° max`),
    row("Terrain", "Gentle ground", d.slope, (v) => `${n(v.pct_under_8deg)}% under 8°`),
    row("Soil", "Main soil", d.soil, (v) => {
      const m = mainSoil(v);
      return m
        ? `${m.component ?? "unnamed"} (${m.pct_of_map_unit ?? "?"}% of the map unit)`
        : null;
    }),
    row("Soil", "Drainage", d.soil, (v) => mainSoil(v)?.drainage ?? null),
    row("Soil", "Farmland class", d.soil, (v) => mainSoil(v)?.farmland_class ?? null),
    row("Soil", "Hydrologic group", d.soil, (v) => mainSoil(v)?.hydrologic_group ?? null),
    row("Soil", "Septic fields (NRCS)", d.soil, (v) => mainSoil(v)?.septic_rating ?? null),
    row("Sun", "10 kW solar yield", d.solar_10kw, (v) => `${n(v.annual_kwh)} kWh/yr`),
    row("Sun", "Capacity factor", d.solar_10kw, (v) => `${n(v.capacity_factor, 1)}%`),
    row(
      "Climate",
      "Daily low / high",
      d.climate_10yr,
      (v) => `${lowHighF(v.tmin_c, v.tmax_c)}, ${v.years}`,
    ),
    row(
      "Climate",
      "Precipitation",
      d.climate_10yr,
      (v) => `${n(v.precip_mm_yr / 25.4, 1)} in/yr (${n(v.precip_mm_yr)} mm)`,
    ),
    row("Climate", "Frost days", d.climate_10yr, (v) => `${n(v.frost_days_yr)} a year`),
    row("Growing season", "Frost-free days", d.growing, (v) =>
      v.frost_free_days == null
        ? null
        : `${v.frost_free_days} (last frost ~${monthDay(v.last_spring_frost)}, first ~${monthDay(v.first_fall_frost)}; ${v.station}, ${miles(v.station_km)})`,
    ),
    row("Growing season", "Hardiness zone", d.growing, (v) =>
      v.hardiness_zone == null
        ? null
        : `USDA ${v.hardiness_zone} (coldest night averages ${n(v.extreme_min_f ?? 0, 1)} °F)`,
    ),
    row("Wind", "Average speed", d.wind, (v) =>
      v.mean_mph == null ? null : `${n(v.mean_mph, 1)} mph (${v.station}, ${miles(v.station_km)})`,
    ),
    row("Wind", "Most often from", d.wind, (v) =>
      v.prevailing == null
        ? null
        : `${v.prevailing}${v.calm_pct != null ? `; calm ${n(v.calm_pct)}% of the time` : ""}`,
    ),
    row("Climate ahead", "Days ≥ 95 °F a year", d.future, (v) => trend(v, (x) => x.days_ge95f, 0)),
    row("Climate ahead", "Nights ≤ 32 °F a year", d.future, (v) =>
      trend(v, (x) => x.frost_nights, 0),
    ),
    row("Climate ahead", "Precipitation, in a year", d.future, (v) =>
      trend(v, (x) => x.precip_in, 1),
    ),
    row("Nearby", "Road", d.nearby, (v) =>
      v.road_km == null
        ? nearbyGap(d.nearby?.note, "road")
        : `${miles(v.road_km)}${v.road_name ? `, ${v.road_name}` : ""}`,
    ),
    row("Nearby", "Water", d.nearby, (v) =>
      v.water_km == null
        ? nearbyGap(d.nearby?.note, "water")
        : v.on_water
          ? `On open water${v.water_name ? `, ${v.water_name}` : ""}`
          : `${miles(v.water_km)}${v.water_name ? `, ${v.water_name}` : ""}`,
    ),
    row("Nearby", "Town", d.nearby, (v) =>
      v.town == null || v.town_km == null ? null : `${v.town}, ${miles(v.town_km)}`,
    ),
    row("Water", "Groundwater (nearest well)", d.groundwater, (v) => {
      const w = v.nearest[0];
      return w
        ? `${feetFromFt(w.depth_to_water_ft)} down, ${miles(w.distance_km)} away (${w.measured ?? "date unknown"})`
        : null;
    }),
    row("Water", "Recent reading (2015+)", d.groundwater, (v) => {
      const w = v.nearest_recent;
      return w
        ? `${feetFromFt(w.depth_to_water_ft)}, ${miles(w.distance_km)} away (${w.measured})`
        : `none since 2015 within ${miles(v.radius_km)}`;
    }),
    row("Hazards", "Flood zone", d.hazards, (v) =>
      v.flood_zone == null
        ? floodGap(d.hazards?.note)
        : floodShort(v.flood_zone, v.flood_zone_subtype, v.in_sfha),
    ),
    row("Hazards", "Wildfire, chance a year", d.hazards, (v) =>
      v.burn_probability == null ? null : `${n(v.burn_probability * 100, 2)}%`,
    ),
    row("Hazards", "Seismic design category", d.seismic, (v) =>
      v.sdc == null
        ? null
        : `${v.sdc} (ASCE 7-22, risk category ${v.risk_category}, ${v.site_class} site class)`,
    ),
    row("Hazards", "Design accelerations", d.seismic, (v) =>
      v.sds == null || v.sd1 == null ? null : `SDS ${n(v.sds, 2)} g, SD1 ${n(v.sd1, 2)} g`,
    ),
  ];
}

/** Unique sources across the data, with the date each was retrieved (for credits). */
export function sourcesOf(d: Partial<SiteData>): { source: string; retrieved: string }[] {
  const seen = new Map<string, string>();
  for (const s of Object.values(d) as (Sourced<unknown> | undefined)[]) {
    if (s?.source && !seen.has(s.source)) seen.set(s.source, day(s.retrieved_at));
  }
  return [...seen].map(([source, retrieved]) => ({ source, retrieved }));
}
