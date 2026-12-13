import { describe, expect, it } from "vitest";
import { planWarnings, type BuildingPlan, type RoomType } from "../plan";
import { cabinPlan, TEMPLATES } from "../templates";

/** The cabin with a second floor of the same rooms, retyped. */
function twoStorey(types: [RoomType, RoomType, RoomType]): BuildingPlan {
  const base = cabinPlan();
  return {
    ...base,
    floors: [
      {
        rooms: base.rooms.map((r, i) => ({
          ...r,
          id: `up-${r.id}`,
          name: `Up ${types[i]}`,
          type: types[i],
        })),
        openings: [],
      },
    ],
  };
}

describe("wet rooms stacked", () => {
  it("flags an upstairs bath over a dry room", () => {
    // Upstairs: over the living room a bedroom, over the bedroom a bath, over the bath a bath.
    const w = planWarnings(twoStorey(["bedroom", "bath", "bath"]));
    const wet = w.filter((x) => x.includes("drains run through the ceiling"));
    // The bath over the bedroom sits beside the bath below (within 0.3 m): it shares the wall.
    expect(wet).toEqual([]);
    // With the bath below made a store room, nothing wet is under or beside the bath above.
    const dry = twoStorey(["bath", "bedroom", "bedroom"]);
    dry.rooms = dry.rooms.map((r) => (r.type === "bath" ? { ...r, type: "storage" } : r));
    const far = planWarnings(dry);
    expect(far.some((x) => x.includes("Up bath isn't over a bath, kitchen or utility"))).toBe(true);
  });

  it("is quiet when the kitchen below takes the stack", () => {
    const plan = twoStorey(["bedroom", "bedroom", "bath"]);
    plan.rooms = plan.rooms.map((r) => (r.id === "living" ? { ...r, type: "kitchen" } : r));
    expect(planWarnings(plan).some((x) => x.includes("drains run"))).toBe(false);
  });
});

describe("bedroom escape windows", () => {
  it("passes the templates' bedroom windows", () => {
    for (const make of Object.values(TEMPLATES)) {
      expect(planWarnings(make()).filter((w) => w.includes("escape through"))).toEqual([]);
    }
  });

  it("flags a bedroom whose windows are too small or too high", () => {
    const plan = cabinPlan();
    plan.openings = plan.openings.map((o) =>
      o.room === "bed" && o.type === "window" ? { ...o, width: 0.6, height: 0.6 } : o,
    );
    expect(planWarnings(plan).some((w) => w.includes("Bedroom: no window is big"))).toBe(true);
    const high = cabinPlan();
    high.openings = high.openings.map((o) =>
      o.room === "bed" && o.type === "window" ? { ...o, sill: 1.3 } : o,
    );
    expect(planWarnings(high).some((w) => w.includes("the sill at most 44″"))).toBe(true);
  });
});

describe("bath sizes", () => {
  it("warns of a bath too narrow for a toilet, and one too small for a tub", () => {
    const tight = cabinPlan();
    // The bath down to 0.8 m by 2.4 m (the bedroom takes the rest).
    tight.rooms = tight.rooms.map((r) =>
      r.id === "bath" ? { ...r, x: 7.2, w: 0.8 } : r.id === "bed" ? { ...r, w: 3, d: 6 } : r,
    );
    tight.rooms.push({ id: "store", name: "Store", type: "storage", x: 5, y: 3.6, w: 2.2, d: 2.4 });
    tight.rooms = tight.rooms.map((r) => (r.id === "bed" ? { ...r, d: 3.6 } : r));
    const w = planWarnings(tight);
    expect(w.some((x) => /Bath is \d+″ across: a toilet needs 30″/.test(x))).toBe(true);
    const small = cabinPlan();
    small.rooms = small.rooms.map((r) => (r.id === "bath" ? { ...r, w: 1.4, x: 6.6 } : r));
    small.rooms.push({ id: "st", name: "Store", type: "storage", x: 5, y: 3.6, w: 1.6, d: 2.4 });
    expect(planWarnings(small).some((x) => x.includes("not a 5 ft tub"))).toBe(true);
    expect(planWarnings(cabinPlan()).some((x) => x.includes("5 × 7 ft"))).toBe(false);
  });
});
