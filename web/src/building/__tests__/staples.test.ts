import { describe, expect, it } from "vitest";
import type { Staples } from "../../api/types";
import { staplesFor } from "../staples";

const S: Staples = {
  per_person: [
    { food: "Wheat flour", amount: 132.9, unit: "lb", year: 2022, source: "ERS", url: "" },
    { food: "Eggs", amount: 279.6, unit: "eggs", year: 2021, source: "ERS", url: "" },
    { food: "Beef", amount: 84, unit: "lb carcass", year: 2021, source: "ERS", url: "" },
    { food: "Pork", amount: 65.2, unit: "lb carcass", year: 2021, source: "ERS", url: "" },
    { food: "Chicken", amount: 113.1, unit: "lb carcass", year: 2021, source: "ERS", url: "" },
    { food: "Milk to drink", amount: 134.4, unit: "lb", year: 2021, source: "ERS", url: "" },
    {
      food: "Lamb and mutton",
      amount: null,
      unit: "lb carcass",
      year: null,
      source: "ERS",
      url: "",
    },
  ],
  yields: [
    { key: "eggs_per_hen", amount: 288, unit: "", basis: "", source: "NASS", url: "" },
    { key: "beef_per_steer", amount: 878, unit: "", basis: "", source: "NASS", url: "" },
    { key: "pork_per_hog", amount: 215, unit: "", basis: "", source: "NASS", url: "" },
    { key: "lamb_per_sheep", amount: 61, unit: "", basis: "", source: "NASS", url: "" },
    {
      key: "wheat_bu_per_100lb_flour",
      amount: 2.252,
      unit: "",
      basis: "",
      source: "AH-697",
      url: "",
    },
    { key: "chicken_per_bird", amount: 5.01, unit: "", basis: "", source: "NASS", url: "" },
    { key: "milk_nubian", amount: 2018, unit: "", basis: "", source: "PSU", url: "" },
    { key: "milk_nigerian_dwarf", amount: 795, unit: "", basis: "", source: "PSU", url: "" },
  ],
  retrieved_at: "2026-11-07T00:00:00+00:00",
  note: "",
};

describe("staples for a household", () => {
  it("multiplies by the household and says what raises it", () => {
    const by = Object.fromEntries(staplesFor(S, 4, 25).map((l) => [l.food, l]));
    expect(by["Eggs"].amount).toBeCloseTo(1118.4);
    expect(by["Eggs"].supply).toBe("3.9 laying hens at 288 eggs a hen a year");
    expect(by["Pork"].supply).toBe("1.2 hogs at 215 lb carcass each");
    expect(by["Beef"].supply).toMatch(/^0\.4 head of cattle/);
    // 4 × 132.9 lb = 531.6 lb flour → 11.97 bushels → 0.48 acres at 25 bu/acre.
    expect(by["Wheat flour"].supply).toBe("12 bushels of wheat: about 0.48 acres at the soil survey's 25 bushels an acre");
    expect(by["Milk to drink"].supply).toMatch(/^0\.3 Nubian does in milk/);
  }); // prettier-ignore

  it("leaves unknown what has no source, and counts broilers", () => {
    const by = Object.fromEntries(staplesFor(S, 2, null).map((l) => [l.food, l]));
    expect(by["Chicken"].supply).toBe("45 broilers at 5.01 lb ready-to-cook each"); // 2 × 113.1 lb
    expect(by["Lamb and mutton"].amount).toBeNull();
    expect(by["Wheat flour"].supply).toMatch(/acres unknown/);
  });
});
