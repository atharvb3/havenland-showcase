import { describe, expect, it } from "vitest";
import {
  clearRect,
  deriveWalls,
  doorLinks,
  doorRooms,
  netRoomArea,
  OUTSIDE,
  outsideSize,
  planWarnings,
  validatePlan,
  type BuildingPlan,
} from "../plan";
import { TEMPLATES } from "../templates";

describe("templates", () => {
  for (const [kind, make] of Object.entries(TEMPLATES)) {
    it(`${kind} is a valid plan`, () => {
      expect(validatePlan(make())).toEqual([]);
    });
  }
});

describe("deriveWalls", () => {
  it("makes four exterior walls plus merged interior partitions", () => {
    const plan = TEMPLATES.cabin();
    const walls = deriveWalls(plan);
    const ext = walls.filter((w) => w.exterior);
    const int = walls.filter((w) => !w.exterior);
    expect(ext).toHaveLength(4);
    // The cabin has one partition between living and the bed/bath stack (x = 5, full depth)
    // and one between bedroom and bath (y = 3.6, from x = 5 to 8).
    expect(int.map((w) => [w.orient, w.at, w.from, w.to])).toEqual(
      expect.arrayContaining([
        ["v", 5, 0, 6],
        ["h", 3.6, 5, 8],
      ]),
    );
    expect(int).toHaveLength(2);
  });

  it("puts each opening on its wall once, measured from the wall start", () => {
    const walls = deriveWalls(TEMPLATES.cabin());
    const partition = walls.find((w) => !w.exterior && w.orient === "v")!;
    expect(partition.openings.map((o) => [o.id, o.start, o.end])).toEqual([
      ["d-bed", 1.2, 2.114], // 3′-0″ doors
      ["d-bath", 4.6, 5.413], // 2′-8″
    ]);
    const south = walls.find((w) => w.id === "ext-s")!;
    expect(south.openings.map((o) => o.id)).toEqual(["front"]);
  });
});

describe("validatePlan", () => {
  it("flags overlaps, gaps, misplaced openings, and unreachable rooms", () => {
    const plan: BuildingPlan = TEMPLATES.cabin();
    plan.rooms[1] = { ...plan.rooms[1], d: 3 }; // leaves a 0.6 m gap above the bath
    plan.openings = plan.openings.filter((o) => o.id !== "d-bath"); // bath now unreachable
    plan.openings.push({
      id: "bad",
      type: "window",
      room: "bed",
      side: "s",
      offset: 0.5,
      width: 1,
      height: 1,
      sill: 1,
    });
    const errors = validatePlan(plan).join("\n");
    expect(errors).toMatch(/must fill it/);
    expect(errors).toMatch(/Bath can't be reached/);
    expect(errors).toMatch(/window on an inside wall/);
  });

  it("requires an outside door", () => {
    const plan = TEMPLATES.greenhouse();
    plan.openings = [];
    expect(validatePlan(plan).join()).toMatch(/needs an outside door/);
  });

  it("links rooms through interior doors and to the outside", () => {
    const links = doorLinks(TEMPLATES.cabin());
    expect(links).toEqual(
      expect.arrayContaining([
        ["living", OUTSIDE],
        ["living", "bed"],
        ["living", "bath"],
      ]),
    );
  });
});

describe("validatePlan: doors and windows", () => {
  const withOpening = (patch: Partial<BuildingPlan["openings"][number]>) => {
    const plan = TEMPLATES.cabin();
    plan.openings.push({
      id: "new",
      type: "window",
      room: "bath",
      side: "s",
      offset: 0.6,
      width: 1,
      height: 1,
      sill: 1,
      ...patch,
    });
    return validatePlan(plan).join("\n");
  };

  it("accepts a well-placed window", () => {
    expect(withOpening({})).toBe("");
  });

  it("flags windows overlapping on the same wall", () => {
    // The bedroom's north window spans 0.9-2.1 m along its side; this one 1.5-2.5 m.
    const errors = withOpening({ room: "bed", side: "n", offset: 1.5 });
    expect(errors).toMatch(
      /window on Bedroom's north wall overlaps the window on Bedroom's north wall/,
    );
  });

  it("flags openings overlapping across rooms on one wall line", () => {
    // A door from the bath onto the living room's east wall line, over the existing bath door.
    const errors = withOpening({
      type: "door",
      room: "bath",
      side: "w",
      offset: 0.9,
      sill: 0,
      height: 2.1,
    });
    expect(errors).toMatch(
      /door on Living \+ kitchen's east wall overlaps the door on Bath's west wall/,
    );
  });

  it("doesn't flag a door both rooms list (the same doorway)", () => {
    // The living room's 2′-8″ bath door (y 4.6-5.413 on x = 5), listed again from the bath side.
    const errors = withOpening({
      type: "door",
      room: "bath",
      side: "w",
      offset: 1.0,
      width: 0.813,
      sill: 0,
      height: 2.032,
    });
    expect(errors).toBe("");
  });

  it("flags zero-width and tiny openings", () => {
    expect(withOpening({ width: 0 })).toMatch(/window on Bath's south wall is too small/);
    expect(withOpening({ height: 0.1 })).toMatch(/too small/);
  });

  it("flags a sill below the floor and a head above the wall", () => {
    expect(withOpening({ sill: -1 })).toMatch(/window on Bath's south wall starts below the floor/);
    expect(withOpening({ sill: 1.5, height: 1.5 })).toMatch(
      /window on Bath is taller than the wall/,
    );
  });

  it("flags windows and glass doors in interior walls, not doors", () => {
    expect(withOpening({ side: "n" })).toMatch(/Bath has a window on an inside wall/);
    expect(withOpening({ type: "glass_door", side: "n", sill: 0, height: 2.1 })).toMatch(
      /Bath has a glass door on an inside wall/,
    );
    expect(withOpening({ type: "door", side: "n", offset: 1.5, sill: 0, height: 2.1 })).toBe("");
  });
});

describe("planWarnings", () => {
  it("warns (doesn't fail) when a home's only outside door is a sliding glass door", () => {
    const plan = TEMPLATES.cabin(); // its only outside door is the glass door
    expect(validatePlan(plan)).toEqual([]);
    expect(planWarnings(plan).join()).toMatch(/No side-hinged outside door/);
    plan.openings.push({
      id: "back",
      type: "door",
      room: "living",
      side: "n",
      offset: 3.6,
      width: 0.9,
      height: 2.1,
      sill: 0,
    });
    expect(planWarnings(plan).join()).not.toMatch(/side-hinged/);
  });

  it("doesn't ask a greenhouse for a hinged door, and asks every bedroom for a window", () => {
    expect(planWarnings(TEMPLATES.greenhouse())).toEqual([]);
    const plan = TEMPLATES.cabin();
    plan.openings = plan.openings.filter((o) => o.room !== "bed" || o.type === "door");
    expect(planWarnings(plan).join()).toMatch(/Bedroom has no window/);
  });
});

describe("wall bodies and clear room sizes", () => {
  it("stops interior walls at the face of the wall they meet", () => {
    const walls = deriveWalls(TEMPLATES.cabin());
    const v = walls.find((w) => !w.exterior && w.orient === "v")!; // x = 5, y 0-6
    expect([v.solidFrom, v.solidTo]).toEqual([0.1, 5.9]); // inside the 200 mm outer walls
    const h = walls.find((w) => !w.exterior && w.orient === "h")!; // y = 3.6, x 5-8
    expect([h.solidFrom, h.solidTo]).toEqual([5.05, 7.9]); // 100 mm partition, 200 mm outer wall
    const n = walls.find((w) => w.id === "ext-n")!;
    expect([n.solidFrom, n.solidTo]).toEqual([-0.1, 8.1]); // north and south walls take the corners
    const w = walls.find((x) => x.id === "ext-w")!;
    expect([w.solidFrom, w.solidTo]).toEqual([0.1, 5.9]);
  });

  it("gives each room's clear size inside the wall faces", () => {
    const plan = TEMPLATES.cabin();
    const bed = plan.rooms.find((r) => r.id === "bed")!; // 3 x 3.6 m to the centrelines
    expect(clearRect(plan, bed)).toEqual({ x: 5.05, y: 0.1, w: 2.85, d: 3.45 });
    expect(netRoomArea(plan, bed)).toBeCloseTo(2.85 * 3.45, 9);
    expect(outsideSize(plan)).toEqual({ w: 8.2, d: 6.2 });
  });

  it("names the rooms a door connects, its own room last", () => {
    const plan = TEMPLATES.cabin();
    const door = (id: string) => plan.openings.find((o) => o.id === id)!;
    expect(doorRooms(plan, door("d-bed"))).toEqual(["bed", "living"]);
    expect(doorRooms(plan, door("front"))).toEqual([OUTSIDE, "living"]);
  });
});
