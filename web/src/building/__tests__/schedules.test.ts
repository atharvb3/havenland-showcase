import { describe, expect, it } from "vitest";
import { deriveWalls } from "../plan";
import { schedules } from "../schedules";
import { TEMPLATES } from "../templates";

describe("door, window and room schedules", () => {
  const plan = TEMPLATES.house();
  const s = schedules(plan);

  it("lists each opening once, as the walls hold them", () => {
    const onWalls = deriveWalls(plan).reduce((n, w) => n + w.openings.length, 0);
    expect(s.doors.length + s.windows.length).toBe(onWalls);
    expect(s.windows.every((w) => w.type === "window")).toBe(true);
    expect(s.doors.every((d) => d.type !== "window")).toBe(true);
  });

  it("marks doors D1… and windows W1…, outside ones first, north then clockwise", () => {
    expect(s.doors.map((d) => d.mark)).toEqual(s.doors.map((_, i) => `D${i + 1}`));
    expect(s.windows[0].mark).toBe("W1");
    const firstInterior = s.doors.findIndex((d) => !d.exterior);
    expect(firstInterior).toBeGreaterThan(0);
    expect(s.doors.slice(firstInterior).every((d) => !d.exterior)).toBe(true);
    const order = ["North", "East", "South", "West"];
    const ext = s.windows.map((w) => order.indexOf(w.side));
    expect(ext).toEqual([...ext].sort((a, b) => a - b));
  });

  it("schedules every room with its clear size and net area, finish and ceiling", () => {
    expect(s.rooms).toHaveLength(plan.rooms.length);
    // Centreline areas tile the footprint; clear areas are smaller by the walls.
    expect(s.rooms.reduce((t, r) => t + r.grossM2, 0)).toBeCloseTo(plan.width * plan.depth, 6);
    const bed = s.rooms.find((r) => r.name === "Bedroom 1")!;
    // 4 x 4 m to the centrelines: 100 mm off for the exterior walls, 50 mm for interior ones.
    expect([bed.w, bed.d]).toEqual([3.85, 3.85]);
    expect(bed.areaM2).toBeCloseTo(3.85 * 3.85, 6);
    const bath = s.rooms.find((r) => r.type === "bath")!;
    expect(bath.floor).toBe("tile");
    expect(s.rooms[0].ceilingM).toBe(plan.wall_height);
  });

  it("numbers outside openings clockwise from the north-west corner, as they stand", () => {
    // North wall west to east, east wall north to south, south east to west, west south to north.
    expect(s.windows.map((w) => `${w.mark} ${w.side} ${w.room}`)).toEqual([
      "W1 North Kitchen + dining",
      "W2 North Bedroom 2",
      "W3 East Bedroom 2",
      "W4 East Bath",
      "W5 East Bedroom 1",
      "W6 South Bedroom 1",
      "W7 West Living",
      "W8 West Kitchen + dining",
    ]);
    // Interior doors north to south: the hall's two east doors, then the living room's.
    expect(s.doors.map((d) => d.mark + " " + d.rooms)).toEqual([
      "D1 Outside / Living",
      "D2 Bedroom 2 / Hall",
      "D3 Bath / Hall",
      "D4 Living / Kitchen + dining",
      "D5 Living / Hall",
      "D6 Bedroom 1 / Living",
    ]);
  });

  it("says how each door opens: sliding glass doors slide, hinged ones have a hand", () => {
    const d = (mark: string) => s.doors.find((x) => x.mark === mark)!;
    expect([d("D1").operation, d("D1").hand]).toEqual(["sliding", null]);
    // Hinged at the north jamb of the hall's east wall, swinging west into the hall: RH.
    expect([d("D2").operation, d("D2").hand]).toEqual(["hinged", "RH"]);
    // Hinged at the west jamb of the kitchen's south wall, swinging north into it: LH.
    expect(d("D4").hand).toBe("LH");
  });

  it("flips the hand when the hinges are on the other jamb", () => {
    const d2 = s.doors.find((x) => x.mark === "D2")!;
    const flipped = {
      ...plan,
      openings: plan.openings.map((o) => (o.id === d2.id ? { ...o, hinge: "end" as const } : o)),
    };
    const again = schedules(flipped).doors.find((x) => x.id === d2.id)!;
    expect([again.mark, again.hand]).toEqual(["D2", "LH"]);
  });
});
