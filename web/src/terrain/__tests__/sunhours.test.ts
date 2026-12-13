import { describe, expect, it } from "vitest";
import { sunHours, type SunHoursInput } from "../sunhours";

/** A flat 41 x 41 grid of 1 m cells (±20 m), with the sun in the south at 45° for 1 hour. */
function flat(over: Partial<SunHoursInput> = {}): SunHoursInput {
  const n = 41;
  const s = Math.SQRT1_2;
  return {
    heights: new Float32Array(n * n),
    n,
    r: 20,
    fx: 0,
    fz: 0,
    radius: 15,
    suns: [{ dir: { x: 0, y: s, z: s }, hours: 1 }],
    crowns: [],
    boxes: [],
    ...over,
  };
}
const at = (res: { hours: Float32Array }, x: number, z: number) =>
  res.hours[(z + 20) * 41 + (x + 20)];

describe("sun hours", () => {
  it("lights open ground for every hour the sun is up, and nothing outside the radius", () => {
    const res = sunHours(
      flat({
        suns: [
          { dir: { x: 0, y: 1, z: 0 }, hours: 2 },
          { dir: { x: 0, y: -0.1, z: 1 }, hours: 5 },
        ],
      }),
    );
    expect(at(res, 0, 0)).toBe(2); // the sun below the horizon counts for nothing
    expect(Number.isNaN(at(res, 19, 19))).toBe(true);
    expect(res.maxHours).toBe(2);
  });

  it("shades the ground north of a building by its height, with the sun at 45° south", () => {
    // A 4 m tall box, 6 m across, centred at the origin: its shadow reaches 4 m north of it.
    const box = { x: 0, z: 0, halfW: 3, halfD: 3, rotY: 0, y0: 0, y1: 4 };
    const res = sunHours(flat({ boxes: [box] }));
    expect(at(res, 0, -5)).toBe(0); // 2 m north of the wall: in shadow
    expect(at(res, 0, -8)).toBe(1); // 5 m north: past the shadow
    expect(at(res, 0, 5)).toBe(1); // the sunny south side
    expect(at(res, 0, 0)).toBe(0); // under the roof
  });

  it("shades under and behind a tree crown, and behind a ridge", () => {
    const crown = { x: 0, z: 4, cy: 6, rx: 2, ry: 2 };
    const res = sunHours(flat({ crowns: [crown] }));
    expect(at(res, 0, -2)).toBe(0); // the crown's shadow falls 6 m north of it
    expect(at(res, 0, 8)).toBe(1);
    // A 10 m wall of ground running east-west at z = 6 shades the ground north of it.
    const n = 41;
    const heights = new Float32Array(n * n);
    for (let c = 0; c < n; c++) for (const z of [6, 7]) heights[(z + 20) * n + c] = 10;
    const ridge = sunHours(flat({ heights }));
    expect(at(ridge, 0, 0)).toBe(0);
    expect(at(ridge, 0, -3)).toBe(0); // 9 m behind a 10 m wall at 45°: still shaded
    expect(at(ridge, 0, -10)).toBe(1); // 16 m behind: the sun clears it
    expect(at(ridge, 0, 10)).toBe(1); // south of the ridge
  });
});
