import { describe, expect, it } from "vitest";
import type { SoilComponent } from "../../api/types";
import { acresPerAnimalYear, AUM_LB, grazing } from "../grazing";

const comp = (c: Partial<SoilComponent>): SoilComponent => ({
  map_unit: "x",
  component: "x",
  drainage: null,
  farmland_class: null,
  hydrologic_group: null,
  pct_of_map_unit: 100,
  ...c,
});

describe("grazing (NRCS NRPH method)", () => {
  it("turns range production into AUM per acre at 25% harvest and 912 lb an AUM", () => {
    expect(AUM_LB).toBeCloseTo(912);
    // Three Forks MT, as surveyed 2026: Ryell 35%, Rivra 30%, Fairway 25%.
    const g = grazing([
      comp({ pct_of_map_unit: 35, range_prod_low: 800, range_prod: 1200, range_prod_high: 1500, pasture_aum: 1.2, pasture_crop: "Pasture" }),
      comp({ pct_of_map_unit: 30, range_prod_low: 700, range_prod: 900, range_prod_high: 1100, pasture_aum: 0.5, pasture_crop: "Pasture" }),
      comp({ pct_of_map_unit: 25, range_prod_low: 1000, range_prod: 2000, range_prod_high: 3000, pasture_aum: 1.5, pasture_crop: "Pasture" }),
    ]);
    // (1200·35 + 900·30 + 2000·25) / 90 = 1322 lb → × 0.25 ÷ 912
    expect(g.range!.aum).toBeCloseTo((1322.2 * 0.25) / 912, 2);
    expect(g.range!.low).toBeCloseTo((((800 * 35 + 700 * 30 + 1000 * 25) / 90) * 0.25) / 912, 3);
    expect(g.range!.coveredPct).toBe(90);
    expect(g.range!.from).toEqual(["soil survey"]);
    expect(g.pasture!.aum).toBeCloseTo((1.2 * 35 + 0.5 * 30 + 1.5 * 25) / 90, 3);
    expect(g.pasture!.low).toBeNull(); // the survey gives no unfavourable-year yield here
    expect(g.pasture!.crops).toEqual(["pasture"]);
  }); // prettier-ignore

  it("uses the ecological site where the survey has no production, and says so", () => {
    // Prescott AZ: Balon, ecological site R038XA113AZ, 392 / 905 / 1,555 lb.
    const g = grazing([comp({ pct_of_map_unit: 95, ecosite_prod_low: 392, ecosite_prod: 905, ecosite_prod_high: 1555 })]);
    expect(g.range!.aum).toBeCloseTo((905 * 0.25) / 912, 3);
    expect(g.range!.from).toEqual(["ecological site"]);
    expect(g.pasture).toBeNull();
  }); // prettier-ignore

  it("pasture alone (Mountain Home tall fescue), and nothing at all", () => {
    const g = grazing([
      comp({ pct_of_map_unit: 90, pasture_aum: 5.5, pasture_crop: "Tall fescue" }),
    ]);
    expect(g.range).toBeNull();
    expect(acresPerAnimalYear(g.pasture!.aum)).toBeCloseTo(12 / 5.5, 3);
    expect(grazing([comp({})])).toEqual({ range: null, pasture: null });
    expect(grazing(null)).toEqual({ range: null, pasture: null });
  });
});
