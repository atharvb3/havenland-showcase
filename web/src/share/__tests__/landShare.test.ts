import { describe, expect, it } from "vitest";
import type { Block } from "../../api/types";
import { decodeBuild, encodeBuild, LAND_SHARE_NAME, landLayoutToBuild } from "../build";

const block = (id: string, x: number, y: number, z: number): Block => ({
  id,
  type: "well",
  position: [x, y, z],
  rotation_y: 0.3,
  scale: 1,
});

describe("sharing a land layout's buildings", () => {
  it("recentres the blocks on the flat plot and carries nothing about the site", () => {
    const b = landLayoutToBuild([block("a", 300, 1530.2, -40), block("b", 340, 1528, 0)]);
    expect(b.name).toBe(LAND_SHARE_NAME);
    expect(b.plot).toBe("flat");
    expect(b.origin).toBe("land");
    expect(b.blocks.map((x) => x.position)).toEqual([
      [-20, 0, -20],
      [20, 0, 20],
    ]);
    expect(b.blocks[0].rotation_y).toBe(0.3);
    expect(b.scene).toEqual({ flip: true, ground_y: null, units_per_m: 1 });
    expect(Object.keys(b).sort()).toEqual(["blocks", "name", "origin", "plot", "scene"]);
  });

  it("survives the link round trip, labelled as from a land layout", async () => {
    const data = await encodeBuild(landLayoutToBuild([block("a", 10, 0, 10)]));
    const back = await decodeBuild(data);
    expect(back.origin).toBe("land");
    expect(back.name).toBe(LAND_SHARE_NAME);
    // A plain sandbox build carries no origin.
    const plain = await decodeBuild(
      await encodeBuild({ name: "x", plot: "flat", blocks: [], scene: back.scene }),
    );
    expect(plain.origin).toBeUndefined();
  });

  it("recentres saved versions on the same centre, so they still line up", () => {
    const b = landLayoutToBuild(
      [block("a", 300, 0, -40), block("b", 340, 0, 0)],
      [{ name: "Wider", blocks: [block("a", 290, 0, -40)] }],
    );
    expect(b.versions).toEqual([
      { name: "Wider", blocks: [{ ...block("a", 0, 0, 0), position: [-30, 0, -20] }] },
    ]);
  });
});
