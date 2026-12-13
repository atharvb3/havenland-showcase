import { describe, expect, it } from "vitest";
import { markExtremes, markWords } from "../compare";

describe("best and worst", () => {
  it("marks the lowest as best where lower is better", () => {
    expect(markExtremes([4000, 2500, 3000], "lower")).toEqual(["worst", "best", null]);
    expect(markExtremes([120, 300], "higher")).toEqual(["worst", "best"]);
  });

  it("skips unknowns, needs two known values, and leaves all-equal rows unmarked", () => {
    expect(markExtremes([null, 50, 80], "lower")).toEqual([null, "best", "worst"]);
    expect(markExtremes([null, 50], "lower")).toEqual([null, null]);
    expect(markExtremes([7, 7, 7], "lower")).toEqual([null, null, null]);
  });

  it("ties share the mark", () => {
    expect(markExtremes([10, 10, 20], "lower")).toEqual(["best", "best", "worst"]);
  });

  it("says it in words", () => {
    expect(markWords("best", "lower")).toBe("lowest");
    expect(markWords("worst", "higher")).toBe("lowest");
    expect(markWords(null, "lower")).toBe("");
  });
});
