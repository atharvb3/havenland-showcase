import { describe, expect, it } from "vitest";
import type { GuideCrop } from "../../api/types";
import { cropAreaM2, foodCheck, rowFeet, seasonFit } from "../food";

// Rows as MU Extension G6201 Table 1 gives them (recorded 2026-10-29).
const crop = (c: Partial<GuideCrop> & Pick<GuideCrop, "crop" | "season">): GuideCrop => ({
  fresh: null, processing: null, row_in: null, plant_in: null, days_lo: null, days_hi: null, years: null, ...c,
}); // prettier-ignore
const BEET = crop({ crop: "Beet", season: "cool", fresh: { lo: 5, hi: 10, unit: "feet" }, processing: { lo: 10, hi: 20, unit: "feet" }, row_in: 18, plant_in: 3, days_lo: 55, days_hi: 65 }); // prettier-ignore
const TOMATO = crop({ crop: "Tomato, staked", season: "warm", fresh: { lo: 3, hi: 5, unit: "plants" }, processing: { lo: 5, hi: 10, unit: "plants" }, row_in: 42, plant_in: 18, days_lo: 65, days_hi: 75 }); // prettier-ignore
const PEPPER = crop({ crop: "Pepper", season: "warm", fresh: { lo: 2, hi: 3, unit: "plants" }, row_in: 30, plant_in: 18, days_lo: 70, days_hi: 80 }); // prettier-ignore
const SWEET_POTATO = crop({ crop: "Sweet potato", season: "warm", fresh: { lo: 5, hi: 10, unit: "slips" }, row_in: 30, plant_in: 12, days_lo: 150, days_hi: 150 }); // prettier-ignore
const FT2 = 0.09290304;

describe("food check", () => {
  it("turns counts into row by the in-row spacing", () => {
    expect(rowFeet({ lo: 5, hi: 10, unit: "feet" }, 3)).toEqual([5, 10]);
    expect(rowFeet({ lo: 3, hi: 5, unit: "plants" }, 18)).toEqual([4.5, 7.5]);
    expect(rowFeet({ lo: 3, hi: 5, unit: "plants" }, null)).toBeNull();
  });

  it("sizes a person's crop by row × the distance between rows", () => {
    const [lo, hi] = cropAreaM2(BEET, "fresh")!;
    expect(lo).toBeCloseTo(5 * 1.5 * FT2);
    expect(hi).toBeCloseTo(10 * 1.5 * FT2);
    // For the year, fresh and processing together.
    expect(cropAreaM2(BEET, "year")![1]).toBeCloseTo(30 * 1.5 * FT2);
    // Staked tomatoes: 3–5 plants at 18 in, rows 42 in apart.
    expect(cropAreaM2(TOMATO, "fresh")![0]).toBeCloseTo(4.5 * 3.5 * FT2);
    // No processing amount: fresh only.
    expect(cropAreaM2(PEPPER, "year")).toEqual(cropAreaM2(PEPPER, "fresh"));
  });

  it("checks warm-season crops against the frost-free days", () => {
    expect(seasonFit(TOMATO, 160)).toBe("fits");
    expect(seasonFit(TOMATO, 70)).toBe("tight");
    expect(seasonFit(SWEET_POTATO, 120)).toBe("short");
    expect(seasonFit(BEET, 60)).toBe("cool");
    expect(seasonFit(TOMATO, null)).toBe("unknown");
  });

  it("weighs the household's area against the beds", () => {
    const guide = [BEET, TOMATO, PEPPER, SWEET_POTATO];
    const chosen = ["Beet", "Tomato, staked", "Pepper", "Sweet potato"];
    const one = foodCheck(guide, chosen, 1, "fresh", 0, 120);
    const [lo, hi] = one.needM2;
    expect(foodCheck(guide, chosen, 4, "fresh", 0, 120).needM2[0]).toBeCloseTo(4 * lo);
    expect(foodCheck(guide, chosen, 4, "fresh", 4 * hi + 1, 120).verdict).toBe("enough");
    expect(foodCheck(guide, chosen, 4, "fresh", 4 * lo - 1, 120).verdict).toBe("short");
    expect(foodCheck(guide, chosen, 4, "fresh", (4 * (lo + hi)) / 2, 120).verdict).toBe("maybe");
    expect(one.shortSeason).toEqual(["Sweet potato"]);
    const year = foodCheck(guide, chosen, 1, "year", 0, 120);
    expect(year.crops.find((c) => c.crop === "Pepper")!.freshOnly).toBe(true);
    expect(year.crops.find((c) => c.crop === "Beet")!.freshOnly).toBe(false);
    expect(foodCheck(guide, chosen, 0, "fresh", 10, 120).verdict).toBe("none");
    expect(one.crops.find((c) => c.crop === "Sweet potato")!.days).toBe("150 days");
  });
});
