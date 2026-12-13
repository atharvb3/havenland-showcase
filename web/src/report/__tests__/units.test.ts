import { describe, expect, it } from "vitest";
import type { FitCheck, SiteFields } from "../../api/types";
import {
  degF,
  feet,
  feetFromFt,
  fitValueUS,
  gallons,
  inches,
  lowHighF,
  miles,
  usFirst,
} from "../units";

const S = { source: "Src", retrieved_at: "2026-10-26T00:00:00+00:00" };

describe("US units first", () => {
  it("converts for display, with the metric figure in parentheses", () => {
    expect(feet(1239)).toBe("4,065 ft (1,239 m)");
    expect(feetFromFt(224.7)).toBe("225 ft (68.5 m)");
    expect(miles(0.57)).toBe("0.35 mi (0.57 km)");
    expect(miles(10.6)).toBe("6.6 mi (10.6 km)");
    expect(miles(20.82)).toBe("13 mi (20.8 km)");
    expect(inches(310)).toBe("12.2 in (310 mm)");
    expect(degF(14)).toBe("57 °F (14.0 °C)");
    expect(lowHighF(1.9, 19.5)).toBe("35 / 67 °F (1.9 / 19.5 °C)");
    expect(gallons(274_000)).toBe("72,383 gal (274.0 m³)");
  });

  it("puts US figures first in the API's sentences, keeping its own numbers", () => {
    expect(usFirst("nearest road ≤ 0.5 km passes, ≤ 2 km watch, further fails")).toBe(
      "nearest road ≤ 0.31 mi (0.5 km) passes, ≤ 1.2 mi (2 km) watch, further fails",
    );
    expect(usFirst("≥ 600 mm a year passes")).toBe("≥ 23.6 in (600 mm) a year passes");
    expect(usFirst("pass with ≥ 1,000 m² of soil")).toBe(
      "pass with ≥ 10,764 ft² (1,000 m²) of soil",
    );
    // Not metres of anything else, not twice.
    expect(usFirst("1.5° mean (max 2.7°)")).toBe("1.5° mean (max 2.7°)");
    expect(usFirst("0.31 mi (0.5 km)")).toBe("0.31 mi (0.5 km)");
  });

  it("formats fit values from the site's own fields where it can", () => {
    const c = (id: string, value: string): FitCheck => ({
      id,
      label: id,
      status: "watch",
      value,
      rule: "",
      source: null,
    });
    const d = {
      climate_10yr: {
        ...S,
        value: { tmin_c: 1, tmax_c: 20, precip_mm_yr: 310, frost_days_yr: 90, years: "2016–2025" },
      },
      groundwater: {
        ...S,
        value: {
          radius_km: 10,
          wells_with_levels: 2,
          nearest: [
            {
              id: "a",
              name: null,
              distance_km: 0.57,
              depth_to_water_ft: 224.7,
              measured: "2007-03-01",
              well_depth_ft: null,
              approved: true,
            },
          ],
          nearest_recent: null,
        },
      },
      nearby: {
        ...S,
        value: {
          water_km: null,
          water_name: null,
          road_km: null,
          road_name: null,
          town: "Williamson, AZ",
          town_km: 1.29,
          town_population: 5438,
        },
      },
    } as unknown as Partial<SiteFields>;
    expect(fitValueUS(c("rainfall", "310 mm a year (2016–2025)"), d)).toBe(
      "12.2 in (310 mm) a year (2016–2025)",
    );
    expect(fitValueUS(c("groundwater", "224.7 ft at a well 0.57 km away"), d)).toBe(
      "224.7 ft at a well 0.35 mi (0.57 km) away (measured 2007-03-01)",
    );
    expect(fitValueUS(c("town", "1.29 km to Williamson, AZ"), d)).toBe(
      "0.80 mi (1.29 km) to Williamson, AZ",
    );
    // No road in the data: the API's sentence, converted in place.
    expect(fitValueUS(c("road", "0.4 km to Elm Rd (straight line)"), d)).toBe(
      "0.25 mi (0.4 km) to Elm Rd (straight line)",
    );
    // An unknown keeps its reason.
    expect(fitValueUS({ ...c("road", "unknown (Overpass was busy)"), status: "unknown" }, d)).toBe(
      "unknown (Overpass was busy)",
    );
  });
});
