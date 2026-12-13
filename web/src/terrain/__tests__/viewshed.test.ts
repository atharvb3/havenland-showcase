import { describe, expect, it } from "vitest";
import { viewshed, withCrowns } from "../viewshed";

const N = 81; // ±40 m, 1 m cells
const idx = (x: number, z: number) => (z + 40) * N + (x + 40);

describe("viewshed", () => {
  it("sees all of flat ground", () => {
    const v = viewshed({ surface: new Float32Array(N * N), n: N, r: 40, ox: 0, oz: 0, eye: 1.7 });
    expect(v.share).toBeGreaterThan(0.99);
  });

  it("hides the ground behind a wall, but not the wall's top", () => {
    const s = new Float32Array(N * N);
    for (let x = -40; x <= 40; x++) s[idx(x, -10)] = 5; // a 5 m wall 10 m north
    const v = viewshed({ surface: s, n: N, r: 40, ox: 0, oz: 0, eye: 1.7 });
    expect(v.visible[idx(0, -10)]).toBe(1);
    expect(v.visible[idx(0, -20)]).toBe(0); // in the wall's shadow
    expect(v.visible[idx(0, -39)]).toBe(0); // flat ground stays hidden all the way back
    expect(v.visible[idx(0, 20)]).toBe(1); // the open south
  });

  it("counts tree crowns as obstacles when asked", () => {
    const flat = new Float32Array(N * N);
    const s = withCrowns(flat, N, 40, [[0, -8, 10, 3]]);
    expect(s[idx(0, -8)]).toBe(10);
    expect(s[idx(4, -8)]).toBe(0); // outside the 3 m crown
    const v = viewshed({ surface: s, n: N, r: 40, ox: 0, oz: 0, eye: 1.7 });
    expect(v.visible[idx(0, -20)]).toBe(0); // behind the tree
    expect(v.visible[idx(20, 0)]).toBe(1); // off to the side
  });
});
