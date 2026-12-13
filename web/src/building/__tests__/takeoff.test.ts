import { describe, expect, it } from "vitest";
import { chainArea, gableInfill } from "../roof";
import { schedules } from "../schedules";
import { COST, SLAB_M, SQFT_PER_M2, takeoff } from "../takeoff";
import { TEMPLATES } from "../templates";

describe("materials takeoff", () => {
  const plan = TEMPLATES.house(); // 10 x 8 m to the centrelines, 2.7 m walls, 26° hip, 0.5 m overhang
  const t = takeoff(plan);

  it("measures floor, slab and walls to the outside face of the walls", () => {
    // 200 mm walls centred on the 10 x 8 m lines: 10.2 x 8.2 m outside.
    expect(t.floorM2).toBeCloseTo(10.2 * 8.2, 6);
    expect(t.perimeterM).toBeCloseTo(2 * (10.2 + 8.2), 6);
    expect(t.slabM3).toBeCloseTo(10.2 * 8.2 * SLAB_M, 6);
    expect(t.gableM2).toBe(0); // a hip roof needs no infill
    expect(t.extWallGrossM2).toBeCloseTo(36.8 * 2.7, 6);
    const win = plan.openings.filter((o) => o.type === "window");
    expect(t.windows).toBe(win.length);
    expect(t.windowM2).toBeCloseTo(
      win.reduce((s, o) => s + o.width * o.height, 0),
      6,
    );
    expect(t.extWallNetM2).toBeLessThan(t.extWallGrossM2 - t.windowM2 + 1e-9);
    // Eaves 11.2 x 9.2 m (walls' outer faces plus the overhang) at 26°: one pitch all round.
    expect(t.roofM2).toBeCloseTo((11.2 * 9.2) / Math.cos((26 * Math.PI) / 180), 6);
    expect(t.extDoors + t.intDoors).toBe(plan.openings.filter((o) => o.type !== "window").length);
    expect(t.extDoors).toBeGreaterThan(0);
    expect(t.intDoors).toBeGreaterThan(0);
  });

  it("measures rooms, ceilings and linings inside the wall faces", () => {
    const net = schedules(plan).rooms.reduce((s, r) => s + r.areaM2, 0);
    expect(t.netFloorM2).toBeCloseTo(net, 6);
    expect(t.netFloorM2).toBeLessThan(plan.width * plan.depth);
    expect(t.ceilingM2).toBeCloseTo(net, 6);
    expect(t.intWallM2).toBeGreaterThan(0);
    // Inside face of the exterior walls: 9.8 x 7.8 m round, less the same openings.
    const extInside = 2 * (9.8 + 7.8) * 2.7 - (t.extWallGrossM2 - t.extWallNetM2);
    expect(t.liningM2).toBeCloseTo(extInside + 2 * t.intWallM2 + t.ceilingM2, 6);
  });

  it("prices finished space on the gross floor area, never a greenhouse", () => {
    expect(t.costUsd).toBeCloseTo(10.2 * 8.2 * SQFT_PER_M2 * COST.usdPerSqft, 6);
    expect(takeoff(TEMPLATES.greenhouse()).costUsd).toBeNull();
    const flat = { ...plan, roof: { ...plan.roof, type: "flat" as const } };
    expect(takeoff(flat).roofM2).toBeCloseTo(11.2 * 9.2, 6);
  });

  it("adds the gable triangles to the exterior wall area", () => {
    const cabin = TEMPLATES.cabin(); // 8 x 6 m, 30° gable, ridge east-west
    const c = takeoff(cabin);
    // Two triangles on the east and west walls, 6.2 m wide at the outside faces, rising
    // 3.1 m x tan 30° to the ridge.
    const tri = 0.5 * 6.2 * 3.1 * Math.tan(Math.PI / 6);
    expect(c.gableM2).toBeCloseTo(2 * tri, 6);
    expect(c.extWallGrossM2).toBeCloseTo(2 * (8.2 + 6.2) * 2.7 + 2 * tri, 6);
    // A shed roof: two sloped side triangles, plus the high wall carried up to the roof.
    const shed = { ...cabin, roof: { ...cabin.roof, type: "shed" as const, pitch_deg: 10 } };
    const rise = 6.2 * Math.tan(Math.PI / 18);
    const parts = gableInfill(shed);
    expect(parts.map((p) => p.wall).sort()).toEqual(["ext-e", "ext-n", "ext-w"]);
    expect(takeoff(shed).gableM2).toBeCloseTo(2 * (0.5 * 6.2 * rise) + 8.2 * rise, 6);
    expect(chainArea(parts.find((p) => p.wall === "ext-n")!.chain)).toBeCloseTo(8.2 * rise, 6);
    // Turned a quarter (ridge north-south), the gables are on the north and south walls.
    const turned = { ...cabin, roof: { ...cabin.roof, ridge: "y" as const } };
    expect(gableInfill(turned).map((p) => p.wall)).toEqual(["ext-n", "ext-s"]);
  });

  it("counts a door two rooms both list once, as the schedule does", () => {
    const house = TEMPLATES.house();
    const shared = house.openings.find(
      (o) => o.type === "door" && o.side === "s" && o.room !== "living",
    )!;
    // The same doorway, anchored from the room on its other side as well (AI plans do this).
    const room = house.rooms.find((r) => r.id === shared.room)!;
    const other = house.rooms.find(
      (r) =>
        Math.abs(r.y - (room.y + room.d)) < 0.01 &&
        r.x <= room.x + shared.offset &&
        r.x + r.w >= room.x + shared.offset + shared.width,
    )!;
    const twice = {
      ...house,
      openings: [
        ...house.openings,
        {
          ...shared,
          id: "dup",
          room: other.id,
          side: "n" as const,
          offset: room.x + shared.offset - other.x,
        },
      ],
    };
    const before = takeoff(house);
    const after = takeoff(twice);
    expect(after.intDoors).toBe(before.intDoors);
    expect(after.intWallM2).toBeCloseTo(before.intWallM2, 6);
    expect(schedules(twice).doors).toHaveLength(schedules(house).doors.length);
  });
});

describe("a basement in the takeoff", () => {
  it("counts its 8 in walls round the outside face, down to its floor", async () => {
    const { takeoff, BASEMENT_WALL } = await import("../takeoff");
    const { outsideSize } = await import("../plan");
    const { TEMPLATES } = await import("../templates");
    const plan = TEMPLATES.cabin();
    expect(takeoff(plan).basementWallM3).toBe(0);
    const t = takeoff({ ...plan, basement: { depth: 2.4 } });
    const out = outsideSize(plan);
    const expected = 2 * (out.w + out.d - 2 * BASEMENT_WALL) * (2.4 + 0.18) * BASEMENT_WALL;
    expect(t.basementWallM3).toBeCloseTo(expected, 6);
    expect(t.basementWallM3).toBeGreaterThan(3);
  });
});
