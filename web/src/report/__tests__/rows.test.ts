import { describe, expect, it } from "vitest";
import { monthDay, siteRows, sourcesOf, tidyNote } from "../rows";

const S = { source: "Src A", retrieved_at: "2026-10-25T03:00:00+00:00" };

describe("site rows", () => {
  it("formats values with units and keeps source and date", () => {
    const rows = siteRows({
      elevation_m: { ...S, value: 1592.2 },
      climate_10yr: {
        ...S,
        source: "Src B",
        value: {
          tmin_c: 8,
          tmax_c: 21.3,
          precip_mm_yr: 318,
          frost_days_yr: 76,
          years: "2016-2025",
        },
      },
    });
    const elev = rows.find((r) => r.label === "Elevation")!;
    expect(elev).toMatchObject({
      value: "5,224 ft (1,592 m)",
      known: true,
      source: "Src A",
      retrieved: "2026-10-25",
    });
    expect(rows.find((r) => r.label === "Precipitation")!.value).toBe("12.5 in/yr (318 mm)");
  });

  it("missing data is unknown, with the reason, never a guess", () => {
    const rows = siteRows({
      nearby: { ...S, value: null, note: "Overpass was busy" },
      hazards: { ...S, value: { flood_zone: null } as never },
    });
    const road = rows.find((r) => r.label === "Road")!;
    expect(road.known).toBe(false);
    expect(road.value).toBe("unknown (Overpass was busy)");
    expect(rows.find((r) => r.label === "Flood zone")!.value).toBe(
      "unknown (not in FEMA's answer)",
    );
    // A timeout isn't "no map here".
    const slow = siteRows({
      hazards: {
        ...S,
        value: { flood_zone: null } as never,
        note: "Flood maps unavailable (ReadTimeout); reload to retry",
      },
    });
    expect(slow.find((r) => r.label === "Flood zone")!.value).toContain(
      "FEMA's flood map didn't answer (ReadTimeout)",
    );
    expect(rows.find((r) => r.label === "Elevation")!.value).toBe("unknown (not loaded)");
  });

  it("no recent groundwater reading is said plainly, not as unknown", () => {
    const well = {
      id: "w",
      name: null,
      distance_km: 0.8,
      depth_to_water_ft: 52.8,
      measured: "1982-03-04",
      well_depth_ft: null,
      approved: true,
    };
    const rows = siteRows({
      groundwater: {
        ...S,
        note: "The nearest readings go back to 1982",
        value: { radius_km: 10, wells_with_levels: 1, nearest: [well], nearest_recent: null },
      },
    });
    expect(rows.find((r) => r.label === "Recent reading (2015+)")!.value).toBe(
      "none since 2015 within 6.2 mi (10 km)",
    );
    expect(rows.find((r) => r.label === "Groundwater (nearest well)")!.value).toBe(
      "53 ft (16.1 m) down, 0.50 mi (0.8 km) away (1982-03-04)",
    );
  });

  it("the main soil is the biggest component", () => {
    const soil = (name: string, pct: number, drainage: string) => ({
      map_unit: "m",
      component: name,
      drainage,
      farmland_class: "Not prime farmland",
      hydrologic_group: "C",
      pct_of_map_unit: pct,
    });
    const rows = siteRows({
      soil: {
        ...S,
        value: [soil("Minor", 20, "Poorly drained"), soil("Lonti", 60, "Well drained")],
      },
    });
    expect(rows.find((r) => r.label === "Main soil")!.value).toBe("Lonti (60% of the map unit)");
    expect(rows.find((r) => r.label === "Drainage")!.value).toBe("Well drained");
  });

  it("collects each source once", () => {
    const src = sourcesOf({ elevation_m: { ...S, value: 1 }, slope: { ...S, value: null } });
    expect(src).toEqual([{ source: "Src A", retrieved: "2026-10-25" }]);
  });

  it("gives the growing season with its station, and dates as month and day", () => {
    const rows = siteRows({
      growing: {
        ...S,
        value: {
          station: "Prescott Love Fld, AZ",
          station_id: "USW00023184",
          station_km: 10.7,
          station_elevation_m: 1536.8,
          last_spring_frost: "04-20",
          first_fall_frost: "10-27",
          frost_free_days: 188,
          last_hard_freeze: "04-01",
          extreme_min_f: 10.6,
          extreme_min_years: 27,
          hardiness_zone: "8a",
        },
      },
    });
    expect(rows.find((r) => r.label === "Frost-free days")!.value).toBe(
      "188 (last frost ~Apr 20, first ~Oct 27; Prescott Love Fld, AZ, 6.6 mi (10.7 km))",
    );
    expect(rows.find((r) => r.label === "Hardiness zone")!.value).toBe(
      "USDA 8a (coldest night averages 10.6 °F)",
    );
    expect(monthDay("12-01")).toBe("Dec 1");
  });

  it("reads a projection as a trend with its area", () => {
    const decade = (decade: number, hot: number) => ({
      decade,
      tmax_f: null,
      tmin_f: null,
      days_ge95f: hot,
      days_ge100f: null,
      frost_nights: null,
      precip_in: null,
      wettest_day_in: null,
      longest_dry_days: null,
    });
    const rows = siteRows({
      future: {
        ...S,
        value: {
          area: "Upper Verde watershed",
          area_kind: "watershed",
          area_id: "15060202",
          ssp245: [decade(2010, 26.1), decade(2050, 38.4), decade(2080, 45.7)],
          ssp585: [decade(2010, 25.6), decade(2050, 47.5), decade(2080, 70.6)],
        },
      },
    });
    expect(rows.find((r) => r.label === "Days ≥ 95 °F a year")!.value).toBe(
      "26 (2010s) → 38 (2050s) → 46 (2080s), lower emissions; 48 by the 2050s on a very high path · Upper Verde watershed",
    );
    // A variable the source left out is unknown, never a guess.
    expect(rows.find((r) => r.label === "Nights ≤ 32 °F a year")!.known).toBe(false);
  });

  it("says why a road or water is unknown: a failed lookup, or none mapped nearby", () => {
    const nearby = (note: string) => ({
      ...S,
      note,
      value: { road_km: null, road_name: null, water_km: 1.2, water_name: "Granite Creek" },
    });
    const busy = siteRows({
      nearby: nearby("Roads and water unknown: Overpass was busy a moment ago. Reload to retry."),
    });
    expect(busy.find((r) => r.label === "Road")!.value).toBe(
      "unknown (Overpass was busy a moment ago)",
    );
    const none = siteRows({
      nearby: nearby("Straight-line distances. Roads searched within 5 km"),
    });
    expect(none.find((r) => r.label === "Road")!.value).toBe(
      "unknown (no mapped road within the search radius)",
    );
    expect(none.find((r) => r.label === "Water")!.value).toBe("0.75 mi (1.2 km), Granite Creek");
    // An error with an empty message doesn't leave a dangling colon.
    const cut = siteRows({
      nearby: nearby("Roads and water unknown: Overpass unavailable: . Reload to retry."),
    });
    expect(cut.find((r) => r.label === "Road")!.value).toBe("unknown (Overpass unavailable)");
  });

  it("drops a cut-off tail from a source's note", () => {
    expect(tidyNote("Overpass unavailable: .")).toBe("Overpass unavailable.");
    expect(tidyNote("Overpass unavailable:")).toBe("Overpass unavailable");
    expect(tidyNote("Lookup failed: timeout. Retry")).toBe("Lookup failed: timeout. Retry");
  });
});
