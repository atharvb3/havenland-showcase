import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { toHalf, type SplatMesh } from "@sparkjsdev/spark";
import { hideInBoxes, type ScanRemoval } from "../scanRemovals";

/** A stand-in splat mesh: splats at these centres, opacity byte 200, maybe turned. */
function fakeMesh(centres: [number, number, number][], turn = 0) {
  const arr = new Uint32Array(centres.length * 4);
  centres.forEach(([x, y, z], i) => {
    arr[i * 4] = (0x112233 | (200 << 24)) >>> 0;
    arr[i * 4 + 1] = (toHalf(x) | (toHalf(y) << 16)) >>> 0;
    arr[i * 4 + 2] = toHalf(z);
  });
  const obj = new THREE.Object3D();
  obj.rotation.x = turn;
  const mesh = Object.assign(obj, {
    packedSplats: { packedArray: arr, numSplats: centres.length, needsUpdate: false },
  });
  return mesh as unknown as SplatMesh & {
    packedSplats: { packedArray: Uint32Array; needsUpdate: boolean };
  };
}
const alphaOf = (m: { packedSplats: { packedArray: Uint32Array } }, i: number) =>
  m.packedSplats.packedArray[i * 4] >>> 24;
const box = (extra: Partial<ScanRemoval> = {}): ScanRemoval => ({
  id: "b",
  x: 0,
  y: 0.5,
  z: 0,
  w: 2,
  h: 1,
  d: 2,
  rot: 0,
  floor: true,
  ...extra,
});

describe("removing things from a scan", () => {
  it("hides the splats inside a box, keeps colours, and puts them back", () => {
    const m = fakeMesh([
      [0, 0.5, 0],
      [3, 0.5, 0],
      [0.9, 0.9, -0.9],
    ]);
    expect(hideInBoxes(m, [box()])).toBe(2);
    expect([0, 1, 2].map((i) => alphaOf(m, i))).toEqual([0, 200, 0]);
    expect(m.packedSplats.packedArray[0] & 0xffffff).toBe(0x112233);
    expect(m.packedSplats.needsUpdate).toBe(true);
    expect(hideInBoxes(m, [])).toBe(0);
    expect([0, 1, 2].map((i) => alphaOf(m, i))).toEqual([200, 200, 200]);
  });

  it("works in scene coordinates when the scan is turned, and with turned boxes", () => {
    // Flipped upright (as scans load): a splat at local y = -0.5 sits at scene y = +0.5.
    const flipped = fakeMesh([[0, -0.5, 0]], Math.PI);
    expect(hideInBoxes(flipped, [box()])).toBe(1);
    // A long thin box turned a quarter now runs north-south.
    const m = fakeMesh([
      [0, 0.5, 4],
      [4, 0.5, 0],
    ]);
    hideInBoxes(m, [box({ w: 10, d: 1, rot: Math.PI / 2 })]);
    expect([alphaOf(m, 0), alphaOf(m, 1)]).toEqual([0, 200]);
  });
});
