import { describe, expect, it } from "vitest";
import type { FitCheck, FitReport, UseFit } from "../../api/types";
import {
  buyerSummary,
  listingNoteOk,
  realtorQuestions,
  summaryHeadline,
  usSpelling,
} from "../summary";

const check = (
  id: string,
  status: FitCheck["status"],
  extra: Partial<FitCheck> = {},
): FitCheck => ({
  id,
  label: id[0].toUpperCase() + id.slice(1),
  status,
  value: `${id} value`,
  rule: `${id} rule`,
  source: "Src",
  next_step: status === "pass" ? null : `Ask about ${id}`,
  ...extra,
});

const mkUse = (u: UseFit["use"], title: string, checks: FitCheck[]): UseFit => ({
  use: u,
  title,
  checks,
  passes: checks.filter((c) => c.status === "pass").length,
  watches: checks.filter((c) => c.status === "watch").length,
  fails: checks.filter((c) => c.status === "fail").length,
  unknowns: checks.filter((c) => c.status === "unknown").length,
});

const fit: FitReport = {
  note: "rules of thumb",
  uses: [
    mkUse("homestead", "A home on the land", [
      check("flood", "pass"),
      check("wildfire", "watch"),
      check("groundwater", "watch"),
      check("septic", "fail"),
      check("road", "unknown"),
    ]),
    mkUse("food", "Growing food", [
      check("groundwater", "watch"),
      check("rainfall", "watch"),
      check("parcel", "pass"),
    ]),
    mkUse("community", "Cabins or a small community", [
      check("flood", "pass"),
      check("wildfire", "watch"),
      check("road", "unknown"),
      check("town", "unknown"),
      check("parcel", "watch", { next_step: "Compare the acreage" }),
    ]),
  ],
};

describe("buyer's summary", () => {
  it("lists fails, then watches, then key unknowns, each check once", () => {
    const { items, moreUnknowns } = buyerSummary(fit);
    expect(items.map((x) => [x.key, x.status])).toEqual([
      ["septic", "fail"],
      ["groundwater", "watch"],
      ["wildfire", "watch"],
      ["parcel", "watch"],
      ["rainfall", "watch"],
      ["road", "unknown"],
    ]);
    // "town" is unknown too, but not one a buyer needs first: it's counted, not listed.
    expect(moreUnknowns).toBe(1);
  });

  it("names every use a repeated check affects, and keeps its next step", () => {
    const { items } = buyerSummary(fit);
    const gw = items.find((x) => x.key === "groundwater")!;
    expect(gw.uses).toEqual(["A home on the land", "Growing food"]);
    expect(gw.nextStep).toBe("Ask about groundwater");
    // A check that passes for one use and watches for another is listed at its worst.
    const parcel = items.find((x) => x.key === "parcel")!;
    expect(parcel.uses).toEqual(["Cabins or a small community"]);
    expect(parcel.nextStep).toBe("Compare the acreage");
  });

  it("caps the unknowns and counts the rest", () => {
    const { items, moreUnknowns } = buyerSummary(fit, { maxUnknowns: 0 });
    expect(items.some((x) => x.status === "unknown")).toBe(false);
    expect(moreUnknowns).toBe(2);
  });

  it("adds the listing's notes: problems with the watches, a match last as good news", () => {
    const listing = {
      price_per_acre: 1,
      price_per_mapped_acre: 1,
      vs_assessor_pct: 40,
      vs_mapped_pct: 40,
      notes: [
        "The listing's 14 acres are 40% more than the assessor's 10 for this parcel. The listing may include another parcel: add it with + Neighbouring parcel.",
      ],
    };
    const { items } = buyerSummary(fit, { listing });
    const at = items.findIndex((x) => x.key === "listing-0");
    expect(items[at].status).toBe("watch");
    expect(items[at].note).toContain("+ Neighboring parcel");
    expect(items[at + 1].status).toBe("unknown");

    const ok = buyerSummary(fit, {
      listing: { ...listing, notes: ["The listing's 10 acres match the assessor's 9.988."] },
    });
    expect(ok.items.at(-1)).toMatchObject({ key: "listing-0", status: "ok", nextStep: null });
  });

  it("says so when nothing is flagged, and handles no checks", () => {
    const clean: FitReport = {
      note: "",
      uses: [mkUse("solar", "Solar power", [check("sun", "pass")])],
    };
    const s = buyerSummary(clean);
    expect(s.items).toEqual([]);
    expect(summaryHeadline(s)).toBe("Nothing flagged by the checks");
    expect(buyerSummary(null).items).toEqual([]);
    expect(summaryHeadline(buyerSummary(fit))).toBe("1 to act on · 4 to check · 2 unknown");
  });

  it("realtor questions: every next step once", () => {
    const qs = realtorQuestions(fit);
    expect(qs).toContain("Ask about town");
    expect(qs.filter((q) => q === "Ask about groundwater")).toHaveLength(1);
    expect(qs[0]).toBe("Ask about septic");
  });

  it("tells a matching listing note from a mismatch, and spells it the US way", () => {
    expect(listingNoteOk("The listing's 10 acres match the assessor's 9.988.")).toBe(true);
    expect(listingNoteOk("The listing's 5 acres are 50% fewer than the assessor's 10.")).toBe(
      false,
    );
    expect(usSpelling("+ Neighbouring parcel")).toBe("+ Neighboring parcel");
  });
});
