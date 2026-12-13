import { describe, expect, it } from "vitest";
import { crownGapFt, fireCheck, slopeAround, thinningShape, type FireInput } from "../fireCheck";
import { thinTrees } from "../../terrain/thinning";
import type { LandEdit } from "../../terrain/edits";

const house = { x: 0, z: 0, halfW: 5, halfD: 4, rotY: 0 };
const flat = () => 0;
const base: FireInput = {
  buildings: [{ name: "House", footprint: house, roof: "standing_seam", exterior: "stucco" }],
  trees: [],
  edits: [],
  heightAt: flat,
};
const item = (r: ReturnType<typeof fireCheck>, id: string) => r[0].items.find((i) => i.id === id)!;

describe("fire readiness", () => {
  it("passes a metal-roofed stucco house with nothing around it", () => {
    const r = fireCheck(base);
    expect(item(r, "roof").status).toBe("pass");
    expect(item(r, "walls").status).toBe("pass");
    expect(item(r, "zone0-trees").status).toBe("pass");
    expect(item(r, "spacing").status).toBe("pass");
    expect(item(r, "vents").status).toBe("check"); // never assumed
    expect(r[0].counts.fail).toBe(0);
    expect(r[0].gapFt).toBe(10);
  });

  it("flags wood siding, an unrated roof and a crown over the walls", () => {
    const r = fireCheck({
      ...base,
      buildings: [{ name: "Cabin", footprint: house, roof: "glass", exterior: "cedar_siding" }],
      trees: [[7, 0, 9, 3]], // crown edge 1 m beyond the east wall's 5 m
    });
    expect(item(r, "roof").status).toBe("watch");
    expect(item(r, "walls").status).toBe("watch");
    expect(item(r, "walls").found).toContain("cedar siding");
    expect(item(r, "zone0-trees").status).toBe("fail");
    expect(item(r, "zone0-trees").found).toContain("1 mapped crown");
  });

  it("counts crowns closer than CAL FIRE's gap for the slope", () => {
    // Three trees in zone 1, crowns 1 m apart; a fourth far off on its own.
    const trees: FireInput["trees"] = [
      [15, 0, 10, 2],
      [20, 0, 10, 2],
      [25, 0, 10, 2],
      [-20, 20, 10, 2],
    ];
    const r = fireCheck({ ...base, trees });
    const s = item(r, "spacing");
    expect(s.status).toBe("watch");
    expect(s.found).toContain("4 mapped trees in zones 1–2");
    expect(s.found).toContain("2 stand closer than 10 ft");
    // On a 30% slope the gap is 20 ft, and the label says so.
    const steep = fireCheck({ ...base, trees, heightAt: (x) => 0.3 * x });
    expect(steep[0].gapFt).toBe(20);
    expect(item(steep, "spacing").label).toBe("Crowns 20 ft apart out to 100 ft");
  });

  it("reads Zone 0 mulch, wood fences, decks and close outbuildings from the layout", () => {
    const edits = [
      {
        id: "m",
        type: "surface",
        material: "mulch",
        depth: 0.08,
        shape: { kind: "rect", x: 0, z: 5.5, w: 10, d: 2, rot: 0 },
      },
      {
        id: "f",
        type: "fence",
        kind: "board",
        height: 1.8,
        post_spacing: 2.4,
        shape: {
          kind: "path",
          x: 0,
          z: 0,
          w: 0.2,
          d: 0,
          rot: 0,
          points: [
            [5.5, -10],
            [5.5, 10],
          ],
        },
      },
      { id: "d", type: "deck", y: 0.6, shape: { kind: "rect", x: -7, z: 0, w: 3, d: 4, rot: 0 } },
    ] as LandEdit[];
    const r = fireCheck({
      ...base,
      edits,
      buildings: [
        ...base.buildings,
        {
          name: "Shed",
          footprint: { x: 0, z: 12, halfW: 2, halfD: 2, rotY: 0 },
          roof: null,
          exterior: null,
        },
      ],
    });
    expect(item(r, "zone0-ground").status).toBe("fail");
    expect(item(r, "zone0-fence").status).toBe("fail");
    expect(item(r, "zone0-deck").status).toBe("watch");
    expect(item(r, "outbuildings").status).toBe("watch");
    expect(item(r, "outbuildings").found).toContain("nearest 20 ft");
    // The shed (an existing building) has unknown materials: "check", not a pass.
    expect(r[1].items.find((i) => i.id === "roof")!.status).toBe("check");
  });

  it("says when there's no tree map", () => {
    const r = fireCheck({ ...base, trees: null });
    expect(item(r, "zone0-trees").status).toBe("check");
    expect(r[0].items.some((i) => i.id === "spacing")).toBe(false);
  });

  it("gap by slope, and the slope around a building", () => {
    expect([
      crownGapFt(null),
      crownGapFt(10),
      crownGapFt(20),
      crownGapFt(40),
      crownGapFt(41),
    ]).toEqual([10, 10, 20, 20, 30]);
    expect(slopeAround(house, (x, z) => 0.25 * z)).toBeCloseTo(25, 5);
    expect(slopeAround(house, () => null)).toBeNull();
  });
});

describe("thinning to the fire check's spacing", () => {
  it("clears every pair the spacing item counts, corners of the zone included", () => {
    // A dense stand round the house: crowns 2 m wide every 6 m, out past the 100 ft zone.
    const trees: [number, number, number, number][] = [];
    for (let x = -60; x <= 60; x += 6)
      for (let z = -60; z <= 60; z += 6)
        if (Math.abs(x) > 8 || Math.abs(z) > 8) trees.push([x, z, 12, 2]);
    const before = fireCheck({ ...base, trees });
    expect(before[0].items.find((i) => i.id === "spacing")!.status).toBe("fail");
    const shape = thinningShape(house, trees);
    const gone = thinTrees(trees, shape, before[0].gapFt * 0.3048);
    const after = fireCheck({ ...base, trees: trees.filter((_, i) => !gone.has(i)) });
    expect(after[0].items.find((i) => i.id === "spacing")!.status).toBe("pass");
  });
});
