import { describe, expect, it } from "vitest";
import type { Block } from "../../api/types";
import type { LandEdit } from "../../terrain/edits";
import { improvements } from "../improvements";
import type { Systems } from "../systems";
import { TEMPLATES } from "../templates";

const block = (type: Block["type"], extra: Partial<Block> = {}): Block => ({
  id: type + Math.random(),
  type,
  position: [0, 0, 0],
  rotation_y: 0,
  scale: 1,
  ...extra,
});
const house = block("house", { plan: TEMPLATES.house() });
const systems = (over: Partial<Systems> = {}): Systems => ({
  roofM2: 100, harvestLYear: 30000, bedrooms: 2, people: 4, needLYear: 300000, waterCoverage: 0.1,
  tanks: 1, cisterns: 0, storageL: 17000, storageDays: 20, homes: 1,
  homeLoads: [{ name: "House", people: 4, kwhYear: 13072 }], solarKw: 0, solarKwhYear: null,
  demandKwhYear: 13072, solarCoverage: null, growingM2: 0, ...over,
}); // prettier-ignore

describe("improve this place", () => {
  it("starts from an empty layout with a place to live", () => {
    const r = improvements({ blocks: [], edits: [], systems: null, setbacks: null, zoning: null });
    expect(r.map((i) => i.id)).toEqual(["home"]);
  });

  it("asks for septic, water and a drive for a lone house, needed items first", () => {
    const r = improvements({ blocks: [house], edits: [], systems: systems({ tanks: 0, storageL: 0, storageDays: null }), setbacks: null, zoning: null });
    expect(r.map((i) => [i.id, i.level])).toEqual([
      ["septic", "needed"], ["water", "needed"], ["drive", "recommended"], ["solar", "consider"],
    ]); // prettier-ignore
    expect(r.find((i) => i.id === "solar")!.why).toContain("13,072 kWh a year");
  });

  it("counts the water the roofs catch, storage, and failed checks with their citations", () => {
    const drive = { id: "d", type: "drive", shape: { kind: "path", x: 0, z: 0, w: 3, d: 0, rot: 0 } } as unknown as LandEdit;
    const r = improvements({
      blocks: [house, block("septic"), block("tank")],
      edits: [drive],
      systems: systems(),
      setbacks: [{ id: "well-field", label: "Well to drain field", status: "fail", value: "62 ft (19 m)", rule: "100 ft or more" }],
      zoning: [
        { id: "coverage", label: "Lot coverage", status: "pass", found: "" },
        { id: "height-House", label: "Height: House", status: "fail", found: "33 ft against 30 ft", rule: { id: "max_height_ft", label: "", value: 30, unit: "ft", text: "", cite: { doc: "", edition: "", url: "", section: "§410", page: "38" } } },
      ],
      bareM2: 400,
    }); // prettier-ignore
    const ids = r.map((i) => i.id);
    expect(ids).toEqual(["setback-well-field", "zoning-height-House", "water-more", "cover", "storage", "solar"]);
    expect(r.find((i) => i.id === "water-more")!.why).toContain("about 10% of what 4 people use");
    expect(r.find((i) => i.id === "zoning-height-House")!.why).toBe("33 ft against 30 ft (§410, p. 38)");
    expect(r.find((i) => i.id === "storage")!.why).toContain("about 20 days");
  });

  it("flags a public water system and a shared septic at community scale (federal rules)", () => {
    const homes = Array.from({ length: 6 }, () => block("house", { plan: TEMPLATES.house() }));
    const r = improvements({ blocks: [...homes, block("septic"), block("well")], edits: [], systems: systems({ people: 26, homes: 6 }), setbacks: null, zoning: null });
    const water = r.find((i) => i.id === "public-water")!;
    expect(water.level).toBe("needed");
    expect(water.why).toContain("40 CFR 141.2");
    const sep = r.find((i) => i.id === "shared-septic")!;
    expect(sep.why).toContain("6 homes with plumbing and 1 septic system");
    expect(sep.why).toContain("40 CFR 144.81(9)");
    const small = improvements({ blocks: [homes[0], block("septic"), block("well")], edits: [], systems: systems({ people: 4 }), setbacks: null, zoning: null });
    expect(small.some((i) => i.id === "public-water" || i.id === "shared-septic")).toBe(false);
  });
}); // prettier-ignore
