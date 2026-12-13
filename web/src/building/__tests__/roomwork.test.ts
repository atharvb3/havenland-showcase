import { describe, expect, it } from "vitest";
import type { Block } from "../../api/types";
import { accessChecks } from "../access";
import { finishes, paintLitres } from "../finishes";
import { INDOOR_F, roomLoads } from "../loads";
import { gutters, layoutGutters, storageNeeded } from "../rainwater";
import { DEFAULT_ASSUMPTIONS, envelope, roofArea } from "../systems";
import { cabinPlan, TEMPLATES } from "../templates";

const status = (plan = cabinPlan()) =>
  Object.fromEntries(accessChecks(plan).map((c) => [c.id, c.status]));

describe("accessibility", () => {
  it("checks the cabin's entry, doors, turning room and one-floor living", () => {
    const s = status();
    expect(s.entry).toBe("pass"); // a 6 ft sliding glass door
    // The bath door is a 2′-8″: about 30″ clear.
    expect(s.doors).toBe("watch");
    // The 3 × 2.4 m bath has 60″ to turn in.
    expect(s.turn).toBe("pass");
    expect(s.level).toBe("pass");
  });

  it("fails a tight bath and a narrow entry", () => {
    const plan = cabinPlan();
    plan.rooms = plan.rooms.map((r) => (r.id === "bath" ? { ...r, d: 1.3, y: 4.7 } : r));
    plan.rooms = plan.rooms.map((r) => (r.id === "bed" ? { ...r, d: 4.7 } : r));
    plan.openings = plan.openings
      .filter((o) => o.room !== "bath" || o.type === "door" || o.id === "d-bath")
      .map((o) => (o.id === "front" ? { ...o, type: "door" as const, width: 0.762 } : o));
    const s = status(plan);
    expect(s.turn).toBe("fail");
    expect(s.entry).toBe("fail");
  });
});

describe("finish schedule", () => {
  it("measures each room's floor, net walls and ceiling", () => {
    const f = finishes(cabinPlan());
    expect(f.rooms.map((r) => r.room)).toEqual(["Living + kitchen", "Bedroom", "Bath"]);
    const bath = f.rooms[2];
    // Inside faces: under the 3 × 2.4 m centreline size, so a little less floor.
    expect(bath.floorM2).toBeLessThan(3 * 2.4);
    expect(bath.floorM2).toBeGreaterThan(2.6 * 2.1);
    expect(bath.ceilingM2).toBeCloseTo(bath.floorM2);
    expect(f.floorM2).toBeCloseTo(f.rooms.reduce((s, r) => s + r.floorM2, 0));
    // Walls less doors and windows.
    const gross = f.rooms.reduce((s, r) => s + r.wallM2, 0);
    expect(gross).toBeGreaterThan(50);
    expect(paintLitres(100, 2, 10)).toBe(20);
  });
});

describe("gutters and the tank", () => {
  it("runs gutters along the eaves", () => {
    const plan = cabinPlan(); // a gable along x: two 8 m eaves plus overhangs
    const g = gutters(plan);
    expect(g.runs).toBe(2);
    expect(g.lengthM).toBeGreaterThan(2 * 9);
    expect(g.downspouts).toBe(2);
    expect(gutters({ ...plan, roof: { ...plan.roof, type: "hip" } }).runs).toBe(4);
    expect(gutters({ ...plan, roof: { ...plan.roof, type: "shed" } }).runs).toBe(1);
  });

  it("sizes the tank to carry the dry months, or to keep every drop", () => {
    const cabin: Block = {
      id: "c",
      type: "cabin",
      position: [0, 0, 0],
      rotation_y: 0,
      scale: 1,
      plan: cabinPlan(),
    };
    expect(layoutGutters([cabin]).runs).toBe(2);
    const roof = roofArea(cabin);
    // A wet winter and dry summer: 100 mm a month Oct–Mar, nothing Apr–Sep.
    const rain = [100, 100, 100, 0, 0, 0, 0, 0, 0, 100, 100, 100];
    const year = roof * 600 * 0.8;
    const st = storageNeeded([cabin], rain, 0.8, year * 0.5)!;
    // Half the catch used evenly: the tank carries six dry months of use.
    expect(st.meetsUseL).toBeCloseTo(((year * 0.5) / 12) * 6, -1);
    expect(st.share).toBe(1);
    const thirsty = storageNeeded([cabin], rain, 0.8, year * 2)!;
    expect(thirsty.meetsUseL).toBeNull();
    expect(thirsty.share).toBeCloseTo(0.5);
    expect(thirsty.allRainL).toBeCloseTo((year / 12) * 6, -1);
    expect(storageNeeded([cabin], null, 0.8, 1000)).toBeNull();
  });
});

describe("heating loads", () => {
  it("adds up room by room to the building's heat loss at the design cold", () => {
    const plan = TEMPLATES.house();
    const loads = roomLoads(plan, DEFAULT_ASSUMPTIONS, 0);
    expect(loads.deltaK).toBeCloseTo(((INDOOR_F - 0) * 5) / 9);
    expect(loads.rooms.length).toBe(plan.rooms.length);
    // Within a few percent of the whole-building envelope (room sizes are to the wall centres).
    const block: Block = {
      id: "h",
      type: "house",
      position: [0, 0, 0],
      rotation_y: 0,
      scale: 1,
      plan,
    };
    const whole = envelope([block], DEFAULT_ASSUMPTIONS).ua * loads.deltaK;
    expect(loads.watts / whole).toBeGreaterThan(0.85);
    expect(loads.watts / whole).toBeLessThan(1.1);
    expect(loads.tons).toBeCloseTo(loads.kw / 3.517);
    // An inside room with no outside wall loses only its air (and roof).
    const colder = roomLoads(plan, DEFAULT_ASSUMPTIONS, -20);
    expect(colder.watts).toBeGreaterThan(loads.watts);
  });
});
