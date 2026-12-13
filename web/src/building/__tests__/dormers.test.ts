import { describe, expect, it } from "vitest";
import { attic } from "../attic";
import { elevation } from "../elevations";
import { EXTERIOR_WALL, validatePlan, type BuildingPlan, type Dormer } from "../plan";
import { dormerFaces, dormerProblem } from "../roof";
import { takeoff } from "../takeoff";
import { cabinPlan } from "../templates";

/** The cabin with a steep gable, ridge east-west. */
function steep(dormers: Dormer[]): BuildingPlan {
  const p = cabinPlan();
  return { ...p, roof: { ...p.roof, type: "gable", ridge: "x", pitch_deg: 45, dormers } };
}
const shed: Dormer = { id: "d1", kind: "shed", side: "s", offset: 4, width: 2.4, front: 2.2 };

describe("dormers", () => {
  it("stands a shed dormer's front on the wall and runs its roof back to the main roof", () => {
    const plan = steep([shed]);
    expect(validatePlan(plan)).toEqual([]);
    const [d] = dormerFaces(plan);
    const zWall = plan.depth / 2 + EXTERIOR_WALL / 2;
    const front = d.walls[0];
    for (const p of front) expect(p[2]).toBeCloseTo(zWall, 6);
    expect(Math.max(...front.map((p) => p[1]))).toBeCloseTo(plan.wall_height + 2.2, 6);
    // Its roof meets the main roof (height H + (run − z) tan 45°) at its back edge.
    const back = d.roofs[0][2];
    expect(back[1]).toBeCloseTo(plan.wall_height + (zWall - back[2]), 6);
    expect(d.depthM).toBeGreaterThan(2.2);
    // A front over 7 ft adds standing room to the loft, and roofing to the takeoff.
    const plain = steep([]);
    expect(attic(plan).fullM2).toBeGreaterThan(attic(plain).fullM2);
    expect(attic(plan).dormerM2).toBeGreaterThan(0);
    expect(takeoff(plan).roofM2).toBeGreaterThan(takeoff(plain).roofM2);
  });

  it("mirrors to the north slope and turns with a ridge along y", () => {
    const north = dormerFaces(steep([{ ...shed, side: "n" }]))[0];
    for (const p of north.walls[0]) expect(p[2]).toBeLessThan(0);
    const p = cabinPlan();
    const y: BuildingPlan = {
      ...p,
      roof: {
        ...p.roof,
        type: "gable",
        ridge: "y",
        pitch_deg: 45,
        dormers: [{ ...shed, side: "e", offset: 3 }],
      },
    };
    expect(validatePlan(y)).toEqual([]);
    for (const q of dormerFaces(y)[0].walls[0])
      expect(q[0]).toBeCloseTo(p.width / 2 + EXTERIOR_WALL / 2, 6);
  });

  it("draws a gable dormer with its own ridge, and shows it in the elevation it faces", () => {
    const plan = steep([{ ...shed, kind: "gable", front: 1.4 }]);
    const [d] = dormerFaces(plan);
    expect(d.roofs).toHaveLength(2);
    const ridge = Math.max(...d.walls[0].map((p) => p[1]));
    expect(ridge).toBeCloseTo(plan.wall_height + 1.4 + 1.2, 6); // half its width at 45°
    const south = elevation(plan, "south").shapes.filter((s) => s.kind === "window").length;
    const before = elevation(steep([]), "south").shapes.filter((s) => s.kind === "window").length;
    expect(south).toBe(before + 1);
    expect(elevation(plan, "north").shapes.length).toBe(
      elevation(steep([]), "north").shapes.length,
    );
  });

  it("refuses dormers that can't be built", () => {
    const p = cabinPlan();
    expect(dormerProblem({ ...p, roof: { ...p.roof, type: "hip" } }, shed)).toMatch(/gable/);
    expect(dormerProblem(steep([]), { ...shed, side: "e" })).toMatch(/slope/);
    expect(dormerProblem(steep([]), { ...shed, offset: 0.5 })).toMatch(/ends/);
    const low: BuildingPlan = { ...steep([]), roof: { ...steep([]).roof, pitch_deg: 15 } };
    expect(dormerProblem(low, shed)).toMatch(/ridge/);
    expect(validatePlan(steep([shed, { ...shed, id: "d2", offset: 4.5 }])).join(" ")).toMatch(
      /apart/,
    );
  });
});
