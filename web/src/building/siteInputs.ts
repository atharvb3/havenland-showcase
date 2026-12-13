import type {
  Block,
  Climate,
  Groundwater,
  Growing,
  MonthNormal,
  Solar,
  Sourced,
} from "../api/types";
import { fromLandFrame, perimeterM, type LonLat } from "../parcel/geometry";

/**
 * The site data the layout's systems run on, each with its source, or "unknown" and why: the
 * placed solar's yield (NREL PVWatts), the annual rainfall (one figure for the panel, the
 * report and the year-round view), and the nearest monitored well's depth to water.
 */

const MM_PER_IN = 25.4;
const M_PER_FT = 0.3048;
const day = (iso: string | null | undefined) => (iso ? iso.slice(0, 10) : null);

/** A failure note, without the adapter's "solar unavailable:" lead-in. */
export function reasonOf(note: string | null | undefined): string {
  const why = (note ?? "").replace(/^[^:]*unavailable:\s*/i, "").trim();
  return why || "no reason given";
}

export type SolarYield =
  /** No solar placed. */
  | { state: "none" }
  /** No location (sandbox): nothing to ask PVWatts about. */
  | { state: "no-site" }
  | { state: "loading" }
  | {
      state: "known";
      annualKwh: number;
      monthlyKwh: number[] | null;
      source: string;
      retrieved: string | null;
    }
  | { state: "unknown"; why: string; source: string };

/** The placed solar's yield from a PVWatts answer (or its absence). */
export function solarYieldOf(
  kw: number,
  answer: { state: "idle" | "loading" } | { state: "done"; data: Sourced<Solar> },
  hasSite = true,
): SolarYield {
  if (kw <= 0) return { state: "none" };
  if (!hasSite) return { state: "no-site" };
  if (answer.state !== "done") return { state: "loading" };
  const v = answer.data.value;
  if (!v) return { state: "unknown", why: reasonOf(answer.data.note), source: answer.data.source };
  return {
    state: "known",
    annualKwh: v.annual_kwh,
    monthlyKwh: v.monthly_kwh?.length === 12 ? v.monthly_kwh : null,
    source: answer.data.source,
    retrieved: day(answer.data.retrieved_at),
  };
}

/**
 * The placed kW's yield from the site's 10 kW PVWatts run (PVWatts scales linearly with
 * capacity at a site), as the report reads it.
 */
export function scaledSolar(kw: number, field: Sourced<Solar> | null | undefined): SolarYield {
  if (kw <= 0) return { state: "none" };
  if (!field) return { state: "unknown", why: "not fetched", source: "NREL PVWatts v8" };
  const v = field.value;
  if (!v || !v.system_kw)
    return { state: "unknown", why: reasonOf(field.note), source: field.source };
  const k = kw / v.system_kw;
  return {
    state: "known",
    annualKwh: v.annual_kwh * k,
    monthlyKwh: v.monthly_kwh?.length === 12 ? v.monthly_kwh.map((x) => x * k) : null,
    source: field.source,
    retrieved: day(field.retrieved_at),
  };
}

/** The solar line's value: a yield, "estimating…" only while asking, else unknown and why. */
export function solarText(y: SolarYield, fmt: (n: number) => string): string {
  switch (y.state) {
    case "known":
      return `${fmt(y.annualKwh)} kWh/yr`;
    case "loading":
      return "estimating…";
    case "unknown":
      return `unknown (${y.why})`;
    case "no-site":
      return "unknown (no location)";
    case "none":
      return "none placed";
  }
}

export interface Rainfall {
  /** mm a year, or null when unknown. */
  mmYear: number | null;
  kind: "noaa" | "era5" | null;
  /** What the figure is, for every place it's shown. */
  label: string;
  source: string | null;
  retrieved: string | null;
}

/** The 12 monthly normals' precipitation in mm, or null unless every month is known. */
export function monthlyRainMm(monthly: MonthNormal[] | null | undefined): number[] | null {
  if (!monthly || monthly.length !== 12 || monthly.some((m) => m.precip_in == null)) return null;
  return monthly.map((m) => m.precip_in! * MM_PER_IN);
}

/** Rain by month, mm: NOAA's normals where all twelve are known, else ERA5's monthly averages. */
export function monthlyRain(
  growing: Sourced<Growing> | null | undefined,
  climate: Sourced<Climate> | null | undefined,
): number[] | null {
  return monthlyRainMm(growing?.value?.monthly) ?? climate?.value?.precip_mm_month ?? null;
}

/**
 * One annual rainfall for the layout: NOAA's 1991-2020 normals at the named station when all
 * twelve months are there (the same numbers the year-round view runs on), else the ERA5
 * reanalysis's 10-year average at the point. Says which, everywhere it's used.
 */
export function annualRainfall(
  growing: Sourced<Growing> | null | undefined,
  climate: Sourced<Climate> | null | undefined,
): Rainfall {
  const g = growing?.value;
  const months = monthlyRainMm(g?.monthly);
  if (g && months) {
    return {
      mmYear: months.reduce((a, b) => a + b, 0),
      kind: "noaa",
      label: `NOAA 1991–2020 normals at ${g.station} (${g.station_km.toFixed(0)} km away)`,
      source: growing!.source,
      retrieved: day(growing!.retrieved_at),
    };
  }
  const c = climate?.value;
  if (c) {
    return {
      mmYear: c.precip_mm_yr,
      kind: "era5",
      label: `ERA5 ${c.years} average at the site (no complete NOAA normals nearby)`,
      source: climate!.source,
      retrieved: day(climate!.retrieved_at),
    };
  }
  const why = climate?.note ?? growing?.note;
  return {
    mmYear: null,
    kind: null,
    label: `unknown (${why ? reasonOf(why) : "no rainfall data"})`,
    source: null,
    retrieved: null,
  };
}

export type WellReading =
  | {
      known: true;
      depthFt: number;
      depthM: number;
      name: string | null;
      distanceKm: number;
      /** What distanceKm is measured from: the placed well, or the site point. */
      from: "placed well" | "site point";
      measured: string | null;
      source: string;
      retrieved: string | null;
    }
  | { known: false; why: string };

/**
 * Depth to water at the nearest monitored well (USGS), for a placed well. It's a nearby
 * well's reading, not a test of this site's ground. Given where the placed well is ([lon, lat];
 * only a land layout knows), it reads the monitored well nearest that spot and measures from
 * there; otherwise the one nearest the site point.
 */
export function wellReading(
  field: Sourced<Groundwater> | null | undefined,
  placed?: LonLat | null,
): WellReading {
  if (!field) return { known: false, why: "groundwater data not loaded" };
  const v = field.value;
  if (!v) return { known: false, why: reasonOf(field.note) };
  let w = v.nearest[0];
  if (!w) return { known: false, why: `no monitored well within ${v.radius_km} km` };
  let km: number | null = null;
  if (placed) {
    for (const c of v.nearest) {
      if (c.lat == null || c.lon == null) continue;
      const d = perimeterM([placed, [c.lon, c.lat]], false) / 1000;
      if (km == null || d < km) [w, km] = [c, d];
    }
  }
  return {
    known: true,
    depthFt: w.depth_to_water_ft,
    depthM: w.depth_to_water_ft * M_PER_FT,
    name: w.name,
    distanceKm: km ?? w.distance_km,
    from: km == null ? "site point" : "placed well",
    measured: w.measured,
    source: field.source,
    retrieved: day(field.retrieved_at),
  };
}

/**
 * Where the layout's first well sits as [lon, lat], for a land layout (metres east and south of
 * the site point). Scan and sandbox layouts aren't on the map, so they have none.
 */
export function placedWellAt(
  blocks: Block[],
  site: { lat: number; lon: number } | null | undefined,
  onLand: boolean,
): LonLat | null {
  const b = blocks.find((x) => x.type === "well");
  if (!b || !site || !onLand) return null;
  return fromLandFrame(b.position[0], b.position[2], site.lat, site.lon);
}

/** Months (1-12) whose normal mean temperature is at or below freezing (32 °F). */
export function freezingMonths(monthly: MonthNormal[] | null | undefined): number[] {
  return (monthly ?? []).filter((m) => m.tavg_f != null && m.tavg_f <= 32).map((m) => m.month);
}
