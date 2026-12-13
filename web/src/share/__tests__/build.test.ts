import { describe, expect, it } from "vitest";
import type { Block } from "../../api/types";
import { TEMPLATES } from "../../building/templates";
import { decodeBuild, encodeBuild, hashBuild } from "../build";

const blocks: Block[] = [
  {
    id: "a",
    type: "house",
    position: [1, 0, 2],
    rotation_y: 0.5,
    scale: 1,
    plan: TEMPLATES.house(),
  },
  { id: "b", type: "solar_row", position: [-8, 0, 4], rotation_y: 0, scale: 1, kw: 6 },
];
const scene = { flip: false, ground_y: null, units_per_m: 1 };

describe("shared builds", () => {
  it("round-trips a build through a URL-safe fragment, compressed", async () => {
    const data = await encodeBuild({ name: "My cabin", plot: "flat", blocks, scene });
    expect(data).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(data.length).toBeLessThan(JSON.stringify(blocks).length); // deflate pays for itself
    const back = await decodeBuild(data);
    expect(back.name).toBe("My cabin");
    expect(back.blocks).toEqual(blocks);
    expect(back.scene).toEqual(scene);
    expect(hashBuild(`#build=${data}`)).toBe(data);
    expect(hashBuild("#site=abc")).toBeNull();
  });

  it("refuses damaged or foreign links with a plain reason", async () => {
    const data = await encodeBuild({ name: "x", plot: "flat", blocks, scene });
    await expect(decodeBuild(data.slice(0, data.length / 2))).rejects.toThrow(
      /damaged or cut short/,
    );
    await expect(decodeBuild("not-a-build")).rejects.toThrow();
    // Valid deflate, wrong shape.
    const bytes = new TextEncoder().encode(JSON.stringify({ v: 99, blocks: [] }));
    const other = new Uint8Array(
      await new Response(
        new Blob([bytes]).stream().pipeThrough(new CompressionStream("deflate-raw")),
      ).arrayBuffer(),
    );
    const b64 = btoa(String.fromCharCode(...other))
      .replace(/\+/g, "-")
      .replace(/\//g, "_")
      .replace(/=+$/, "");
    await expect(decodeBuild(b64)).rejects.toThrow(/can open/);
  });

  it("carries saved versions, and opens a link whose versions are damaged without them", async () => {
    const versions = [{ name: "Option A", blocks: [blocks[0]] }];
    const data = await encodeBuild({ name: "Cabin", plot: "flat", blocks, scene, versions });
    expect((await decodeBuild(data)).versions).toEqual(versions);
    const bad = await encodeBuild({
      name: "Cabin",
      plot: "flat",
      blocks,
      scene,
      versions: [{ name: 3, blocks: "x" } as unknown as { name: string; blocks: Block[] }],
    });
    const back = await decodeBuild(bad);
    expect(back.blocks).toEqual(blocks);
    expect(back.versions).toBeUndefined();
  });
});
