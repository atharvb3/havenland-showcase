import { describe, expect, it } from "vitest";
import { roofMesh } from "../existing";

const ring: [number, number][] = [
  [-6, -4],
  [6, -4],
  [6, 4],
  [-6, 4],
];
const roof = { eave_height_m: 3, ridge_height_m: 5.3, pitch_deg: 30, dataset: "TEST", year: 2021 };

function points(m: ReturnType<typeof roofMesh>) {
  const a = m!.geometry.getAttribute("position");
  return Array.from({ length: a.count }, (_, i) => [a.getX(i), a.getY(i), a.getZ(i)]);
}

describe("a lidar roof on an existing building", () => {
  it("puts a gable's ridge along its measured bearing, at the measured rise", () => {
    const ew = points(roofMesh(ring, { ...roof, kind: "gable", ridge_bearing_deg: 90 }, 3));
    const top = ew.filter((p) => p[1] > 5.29);
    expect(top.length).toBeGreaterThan(0);
    for (const p of top) expect(Math.abs(p[2])).toBeLessThan(1e-6); // ridge on z = 0, east-west
    expect(Math.max(...top.map((p) => Math.abs(p[0])))).toBeCloseTo(6, 6);
    // Turned a quarter, the same compass bearing runs along the block's other axis.
    const turned = points(
      roofMesh(ring, { ...roof, kind: "gable", ridge_bearing_deg: 90 }, 3, Math.PI / 2),
    );
    for (const p of turned.filter((q) => q[1] > 5.29)) expect(Math.abs(p[0])).toBeLessThan(1e-6);
  });

  it("runs a hip's ridge along the long side, and adds nothing for flat or complex", () => {
    const hip = points(roofMesh(ring, { ...roof, kind: "hip", ridge_bearing_deg: null }, 3));
    const ridge = hip.filter((p) => p[1] > 5.29);
    expect(Math.max(...ridge.map((p) => Math.abs(p[0])))).toBeCloseTo(2, 6); // 6 − half of 8
    expect(roofMesh(ring, { ...roof, kind: "flat", ridge_bearing_deg: null }, 3)).toBeNull();
    expect(roofMesh(ring, { ...roof, kind: "complex", ridge_bearing_deg: null }, 3)).toBeNull();
  });
});
