import { describe, expect, it } from "vitest";
import type { SoilUnit } from "../../api/types";
import { legend, soilClass } from "../classes";

function unit(over: Partial<SoilUnit> & { septic?: string | null }): SoilUnit {
  const { septic = null, ...rest } = over;
  return {
    mukey: "1",
    symbol: "A",
    name: "A soil",
    farmland_class: null,
    component: "A",
    pct_of_map_unit: 80,
    drainage: null,
    hydrologic_group: null,
    ratings: {
      septic: { rating: septic, reasons: [] },
      dwelling: { rating: null, reasons: [] },
      road: { rating: null, reasons: [] },
      solar: { rating: null, reasons: [] },
    },
    parcel_pct: null,
    ...rest,
  };
}

describe("soil classes", () => {
  it("maps NRCS ratings, whatever their case, and never guesses a missing one", () => {
    expect(soilClass(unit({ septic: "Very limited" }), "septic").label).toBe("Very limited");
    expect(soilClass(unit({ septic: "not limited" }), "septic").rank).toBe(0);
    expect(soilClass(unit({ septic: null }), "septic").label).toBe("Not rated");
    expect(soilClass(unit({ septic: "Not rated" }), "septic").label).toBe("Not rated");
  });

  it("classes drainage and farmland in the survey's words", () => {
    expect(soilClass(unit({ drainage: "Well drained" }), "drainage").label).toBe("Well drained");
    expect(soilClass(unit({ drainage: null }), "drainage").label).toBe("Not rated");
    const f = (t: string) => soilClass(unit({ farmland_class: t }), "farmland").label;
    expect(f("All areas are prime farmland")).toBe("Prime farmland");
    expect(f("Prime farmland if irrigated")).toBe("Prime farmland if…");
    expect(f("Farmland of statewide importance")).toBe("Farmland of statewide importance");
    expect(f("Not prime farmland")).toBe("Not prime farmland");
  });

  it("sums each class's share of the parcel, best class first", () => {
    const rows = legend(
      [
        unit({ mukey: "1", septic: "Very limited", parcel_pct: 60.04 }),
        unit({ mukey: "2", septic: "Very limited", parcel_pct: 10 }),
        unit({ mukey: "3", septic: "Somewhat limited", parcel_pct: 29.96 }),
        unit({ mukey: "4", septic: "Not limited", parcel_pct: null }),
      ],
      "septic",
    );
    expect(rows.map((r) => [r.label, r.parcelPct])).toEqual([
      ["Not limited", null],
      ["Somewhat limited", 30],
      ["Very limited", 70],
    ]);
  });
});
