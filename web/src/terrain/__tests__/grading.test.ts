import { describe, expect, it } from "vitest";
import { siteEarthworks } from "../balance";
import { gradingFrame, gradingPlan, hasGrading } from "../grading";
import { measure } from "../measure";
import { editLabel, newEdit, type HeightAt, type LandEdit } from "../edits";

const slope: HeightAt = (x) => 0.1 * x;
const pad = () => newEdit("level", { kind: "rect", x: 0, z: 0, w: 20, d: 10, rot: 0 }, slope)!;
const note: LandEdit = {
  id: "n",
  name: null,
  type: "note",
  text: "Big oak, keep\nRoots reach 15 m",
  shape: { kind: "ellipse", x: 50, z: 50, w: 3, d: 3, rot: 0 },
};

describe("notes", () => {
  it("are labelled by their first line and don't move earth", () => {
    expect(editLabel(note)).toBe("Big oak, keep");
    expect(editLabel({ ...note, text: "  " })).toBe("Note");
    expect(siteEarthworks(slope, [note]).items).toEqual([]);
  });
});

describe("site earthworks", () => {
  it("adds every edit's cut and fill and the topsoil to strip", () => {
    const berm = newEdit("raise", { kind: "rect", x: 40, z: 0, w: 10, d: 4, rot: 0 }, slope)!;
    const w = siteEarthworks(slope, [pad(), note, berm], 0.2);
    expect(w.items.map((x) => x.label)).toEqual(["Level pad", "Berm"]);
    // A pad at the mean of a steady slope balances; the berm is all fill.
    expect(w.items[0].cutM3).toBeCloseTo(w.items[0].fillM3, 0);
    expect(w.items[1].cutM3).toBe(0);
    expect(w.netM3).toBeLessThan(0);
    expect(w.cutM3 - w.fillM3).toBeCloseTo(w.netM3);
    expect(w.topsoilM3).toBeCloseTo(w.disturbedM2 * 0.2);
    expect(w.unmeasured).toEqual([]);
  });

  it("names an edit off the land instead of counting it as nothing", () => {
    const off: HeightAt = (x, z) => (Math.abs(x) > 30 || Math.abs(z) > 30 ? null : 0.1 * x);
    const far = newEdit("level", { kind: "rect", x: 29, z: 0, w: 10, d: 10, rot: 0 }, slope)!;
    const w = siteEarthworks(off, [far]);
    expect(w.unmeasured).toEqual(["Level pad"]);
    expect(w.items).toEqual([]);
  });
});

describe("grading plan", () => {
  it("frames the earthworks and draws existing and proposed contours in feet", () => {
    expect(hasGrading([note], slope)).toBe(false);
    expect(hasGrading([pad()], null)).toBe(false);
    const f = gradingFrame(slope, [pad(), note])!;
    expect(f[2] - f[0]).toBeCloseTo(f[3] - f[1]);
    expect(f[0]).toBeLessThan(-10);
    const g = gradingPlan(slope, [pad()], 100, 61)!;
    expect(g.intervalFt).toBe(1);
    expect(g.existing.minor.length + g.existing.index.length).toBeGreaterThan(0);
    // Elevations carry the datum: about 100 m, in feet.
    expect(g.existing.minor[1]).toBeGreaterThan(300);
    expect(g.existing.minor[1]).toBeLessThan(360);
    // Inside the pad the proposed ground is level: no contour crosses its middle.
    const crossesMiddle = (a: Float32Array) => {
      for (let i = 0; i < a.length; i += 6)
        if (Math.abs(a[i]) < 4 && Math.abs(a[i + 3]) < 4 && Math.abs(a[i + 2]) < 3) return true;
      return false;
    };
    expect(crossesMiddle(g.existing.minor) || crossesMiddle(g.existing.index)).toBe(true);
    expect(crossesMiddle(g.proposed.minor) || crossesMiddle(g.proposed.index)).toBe(false);
    expect(g.maxCutM).toBeGreaterThan(0.5);
    expect(g.maxFillM).toBeGreaterThan(0.5);
  });

  it("isn't drawn when the frame runs off the land", () => {
    const small: HeightAt = (x, z) => (Math.abs(x) > 12 || Math.abs(z) > 12 ? null : 0.1 * x);
    expect(gradingPlan(small, [pad()], 0)).toBeNull();
  });
});

describe("measure", () => {
  it("measures distance, height, grade and area", () => {
    const m = measure(
      [
        [0, 0],
        [30, 0],
        [30, 40],
      ],
      slope,
    );
    expect(m.horizontalM).toBeCloseTo(70);
    // 30 m at 10 % is a little longer over the ground; the 40 m leg is level.
    expect(m.groundM).toBeCloseTo(Math.hypot(30, 3) + 40, 3);
    expect(m.riseM).toBeCloseTo(3);
    expect(m.gradePct).toBeCloseTo((3 / 50) * 100);
    expect(m.steepestPct).toBeCloseTo(10);
    expect(m.areaM2).toBeCloseTo(600);
    expect(m.perimeterM).toBeCloseTo(120);
  });

  it("says unknown off the land, and needs two points for a distance", () => {
    const edge: HeightAt = (x) => (x > 20 ? null : 0);
    const m = measure(
      [
        [0, 0],
        [30, 0],
      ],
      edge,
    );
    expect(m.horizontalM).toBeCloseTo(30);
    expect(m.groundM).toBeNull();
    expect(m.riseM).toBeNull();
    const one = measure([[0, 0]], slope);
    expect(one.groundM).toBeNull();
    expect(one.areaM2).toBeNull();
  });
});

describe("topsoil by edit", () => {
  it("takes each edit's depth from the survey and lists the ones it can't answer for", () => {
    const a = pad();
    const b = newEdit("raise", { kind: "rect", x: 40, z: 0, w: 10, d: 4, rot: 0 }, slope)!;
    const w = siteEarthworks(slope, [a, b], (e) => (e.id === a.id ? 0.13 : null));
    expect(w.items[0].topsoilM3).toBeCloseTo(w.items[0].areaM2 * 0.13);
    expect(w.items[1].topsoilM3).toBeNull();
    expect(w.topsoilM3).toBeCloseTo(w.items[0].areaM2 * 0.13);
    expect(w.topsoilUnknown).toEqual(["Berm"]);
  });
});
