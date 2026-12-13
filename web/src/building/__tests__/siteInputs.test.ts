import { describe, expect, it } from "vitest";
import type { Climate, Groundwater, Growing, MonthNormal, Solar, Sourced } from "../../api/types";
import {
  annualRainfall,
  freezingMonths,
  placedWellAt,
  reasonOf,
  scaledSolar,
  solarText,
  solarYieldOf,
  wellReading,
} from "../siteInputs";

const fmt = (n: number) => Math.round(n).toLocaleString("en-US");
const solar: Solar = {
  system_kw: 10,
  annual_kwh: 14_000,
  monthly_kwh: [700, 800, 1100, 1250, 1350, 1500, 1600, 1500, 1300, 1100, 1000, 800],
  capacity_factor: 0.16,
};
const answer = (value: Solar | null, note: string | null = null) => ({
  state: "done" as const,
  data: {
    value,
    source: "NREL PVWatts v8",
    retrieved_at: "2026-10-26T05:00:00Z",
    note,
  } as Sourced<Solar>,
});

describe("solar yield states", () => {
  it("says estimating only while asking, and unknown with the reason after", () => {
    expect(solarText(solarYieldOf(12, { state: "loading" }), fmt)).toBe("estimating…");
    const failed = solarYieldOf(12, answer(null, "solar unavailable: rate limit"));
    expect(failed).toEqual({ state: "unknown", why: "rate limit", source: "NREL PVWatts v8" });
    expect(solarText(failed, fmt)).toBe("unknown (rate limit)");
    expect(solarText(solarYieldOf(12, answer(null)), fmt)).toBe("unknown (no reason given)");
    expect(solarText(solarYieldOf(0, answer(solar)), fmt)).toBe("none placed");
    expect(solarText(solarYieldOf(5, { state: "idle" }, false), fmt)).toBe("unknown (no location)");
    const ok = solarYieldOf(10, answer(solar));
    expect(ok).toMatchObject({ state: "known", annualKwh: 14_000, retrieved: "2026-10-26" });
    expect(solarText(ok, fmt)).toBe("14,000 kWh/yr");
  });

  it("scales the site's 10 kW run to the placed kW for the report", () => {
    const field: Sourced<Solar> = { value: solar, source: "NREL PVWatts v8", retrieved_at: "" };
    const y = scaledSolar(5, field);
    expect(y.state === "known" && y.annualKwh).toBe(7_000);
    expect(y.state === "known" && y.monthlyKwh?.[0]).toBe(350);
    expect(scaledSolar(5, { ...field, value: null, note: "solar unavailable: timeout" })).toEqual({
      state: "unknown",
      why: "timeout",
      source: "NREL PVWatts v8",
    });
  });

  it("keeps a reason without its lead-in", () => {
    expect(reasonOf("solar unavailable: rate limit")).toBe("rate limit");
    expect(reasonOf("timeout")).toBe("timeout");
    expect(reasonOf(null)).toBe("no reason given");
  });
});

const months = (precip: (number | null)[], tavg: (number | null)[] = []): MonthNormal[] =>
  precip.map((p, i) => ({
    month: i + 1,
    tavg_f: tavg[i] ?? null,
    precip_in: p,
    snow_in: null,
    heating_degree_days: null,
    cooling_degree_days: null,
  }));
const growing = (monthly: MonthNormal[] | null): Sourced<Growing> => ({
  value: { station: "Trident, MT", station_km: 21.4, monthly } as Growing,
  source: "NOAA NCEI 1991-2020 normals",
  retrieved_at: "2026-10-20T00:00:00Z",
});
const climate: Sourced<Climate> = {
  value: {
    tmin_c: -2,
    tmax_c: 14,
    precip_mm_yr: 405,
    frost_days_yr: 180,
    years: "2015-2024",
  },
  source: "Open-Meteo ERA5",
  retrieved_at: "2026-10-21T00:00:00Z",
};

describe("one annual rainfall", () => {
  it("prefers NOAA normals at the named station when every month is there", () => {
    const r = annualRainfall(growing(months(Array(12).fill(1))), climate);
    expect(r.kind).toBe("noaa");
    expect(r.mmYear).toBeCloseTo(12 * 25.4);
    expect(r.label).toContain("NOAA 1991–2020 normals at Trident, MT");
    expect(r.retrieved).toBe("2026-10-20");
  });

  it("falls back to ERA5, labelled, when the normals are missing or incomplete", () => {
    const gaps = annualRainfall(growing(months([...Array(11).fill(1), null])), climate);
    expect(gaps.kind).toBe("era5");
    expect(gaps.mmYear).toBe(405);
    expect(gaps.label).toContain("ERA5 2015-2024");
    expect(annualRainfall(growing(null), climate).kind).toBe("era5");
    expect(annualRainfall(null, climate).kind).toBe("era5");
  });

  it("is unknown, with why, when neither has it", () => {
    const r = annualRainfall(null, { ...climate, value: null, note: "climate unavailable: 503" });
    expect(r.mmYear).toBeNull();
    expect(r.label).toBe("unknown (503)");
  });
});

describe("the well's water level", () => {
  const gw = (nearest: Groundwater["nearest"]): Sourced<Groundwater> => ({
    value: { radius_km: 16, wells_with_levels: nearest.length, nearest, nearest_recent: null },
    source: "USGS NWIS",
    retrieved_at: "2026-10-22T00:00:00Z",
  });
  it("reads the nearest monitored well, in feet and metres", () => {
    const w = wellReading(
      gw([
        {
          id: "1",
          name: "02N 03E 12ABC",
          distance_km: 9.1,
          depth_to_water_ft: 232,
          measured: "2019-05-02",
          well_depth_ft: 300,
          approved: true,
        },
      ]),
    );
    expect(w).toMatchObject({ known: true, depthFt: 232, distanceKm: 9.1, source: "USGS NWIS" });
    expect(w.known && w.depthM).toBeCloseTo(70.71, 2);
  });
  const near = (id: string, km: number, lat?: number, lon?: number, ft = 100) => ({
    id,
    name: id,
    distance_km: km,
    lat,
    lon,
    depth_to_water_ft: ft,
    measured: "2020-01-01",
    well_depth_ft: null,
    approved: true,
  });
  it("measures from the placed well and reads the monitored well nearest it", () => {
    // Site point at 34.68 N, -112.53. Well A is 1 km north of the site, B 1.2 km east.
    const site = { lat: 34.68, lon: -112.53 };
    const a = near("A", 1.0, 34.68 + 1000 / 111_320, -112.53, 200);
    const b = near(
      "B",
      1.2,
      34.68,
      -112.53 + 1200 / (111_320 * Math.cos((34.68 * Math.PI) / 180)),
      80,
    );
    // The placed well is 1 km east of the site point (x = east, z = south), so B is 200 m away.
    const placed = placedWellAt(
      [{ id: "w", type: "well", position: [1000, 0, 0], rotation_y: 0, scale: 1 }],
      site,
      true,
    );
    const w = wellReading(gw([a, b]), placed);
    expect(w).toMatchObject({ known: true, name: "B", from: "placed well", depthFt: 80 });
    expect(w.known && w.distanceKm).toBeCloseTo(0.2, 2);
  });
  it("falls back to the site point off the land frame or without coordinates", () => {
    const blocks = [
      {
        id: "w",
        type: "well" as const,
        position: [500, 0, 0] as [number, number, number],
        rotation_y: 0,
        scale: 1,
      },
    ];
    expect(placedWellAt(blocks, { lat: 34.68, lon: -112.53 }, false)).toBeNull();
    expect(placedWellAt([], { lat: 34.68, lon: -112.53 }, true)).toBeNull();
    const old = wellReading(gw([near("A", 3.4)]), [-112.53, 34.68]);
    expect(old).toMatchObject({ known: true, distanceKm: 3.4, from: "site point" });
  });
  it("is unknown with the reason otherwise", () => {
    expect(wellReading(gw([]))).toEqual({ known: false, why: "no monitored well within 16 km" });
    expect(wellReading(null).known).toBe(false);
  });
});

describe("freezing months", () => {
  it("lists months whose normal mean is at or below 32 °F", () => {
    const t = [18, 22, 31, 41, 50, 58, 66, 65, 55, 43, 30, 20];
    expect(freezingMonths(months(Array(12).fill(1), t))).toEqual([1, 2, 3, 11, 12]);
    expect(freezingMonths(months(Array(12).fill(1)))).toEqual([]); // unknown: none claimed
  });
});
