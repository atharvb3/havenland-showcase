import { describe, expect, it } from "vitest";
import {
  applyActions,
  blockExtent,
  editContext,
  overlaps,
  reach,
  resolveWhere,
  rowPitch,
  type SiteAction,
} from "../siteEdit";
import { TEMPLATES } from "../../building/templates";
import { outsideSize } from "../../building/plan";
import type { Block } from "../../api/types";

const flat = () => 0;
/** Ground falling 1 m per 10 m to the south. */
const slope = (_x: number, z: number) => -z / 10;
const PARCEL: [number, number][] = [
  [-100, -100],
  [100, -100],
  [100, 100],
  [-100, 100],
];

const house: Block = {
  id: "h1",
  type: "house",
  position: [0, 0, 0],
  rotation_y: 0,
  scale: 1,
  kw: null,
  plan: TEMPLATES.house(),
};
const size = outsideSize(TEMPLATES.house());

describe("placing things relative to others", () => {
  it("puts the gap between the two edges, for turned shapes too", () => {
    const own = { halfW: 2, halfD: 1, rot: 0 };
    const ref = blockExtent(house);
    const at = resolveWhere({ near: { of: "h1", dir: "south", gap: 8 } }, own, () => ref);
    expect(at).toEqual([0, size.d / 2 + 8 + 1]);
    // Turned a quarter, the 4 x 2 thing is 4 deep going south.
    const turned = resolveWhere(
      { near: { of: "h1", dir: "south", gap: 8 } },
      { ...own, rot: Math.PI / 2 },
      () => ref,
    ) as [number, number];
    expect(turned[1]).toBeCloseTo(size.d / 2 + 8 + 2);
    expect(
      reach({ halfW: 5, halfD: 3, rot: 0, ellipse: true }, Math.SQRT1_2, Math.SQRT1_2),
    ).toBeCloseTo(Math.hypot(5, 3) * Math.SQRT1_2);
  });

  it("says what's missing instead of guessing", () => {
    const own = { halfW: 1, halfD: 1, rot: 0 };
    expect(resolveWhere({ near: { of: "x", dir: "east", gap: 1 } }, own, () => null)).toMatch(
      /nothing called x/,
    );
    expect(resolveWhere({ x: 4 }, own, () => null)).toBe("no place given");
    expect(resolveWhere({ near: { of: "site", dir: "west", gap: 10 } }, own, () => null)).toEqual([
      -11, 0,
    ]);
  });

  it("covers a septic system's drain field, behind its tank", () => {
    const e = blockExtent({ type: "septic", position: [0, 0, 0], rotation_y: 0, plan: null });
    expect(e.z).toBeCloseTo(-10.15);
    expect(e.halfD).toBeCloseTo(10.85);
    const turned = blockExtent({
      type: "septic",
      position: [0, 0, 0],
      rotation_y: Math.PI / 2,
      plan: null,
    });
    expect(turned.x).toBeCloseTo(-10.15);
  });

  it("finds overlaps between turned rectangles", () => {
    const a = { x: 0, z: 0, halfW: 5, halfD: 1, rot: 0 };
    expect(overlaps(a, { x: 0, z: 1.5, halfW: 5, halfD: 1, rot: 0 })).toBe(true);
    expect(overlaps(a, { x: 0, z: 2.5, halfW: 5, halfD: 1, rot: 0 })).toBe(false);
    expect(overlaps(a, { x: 6.5, z: 0, halfW: 1, halfD: 5, rot: Math.PI / 2 })).toBe(true);
  });
});

describe("carrying out a change", () => {
  it("places, levels under a ref, digs, plants and removes, measuring each", async () => {
    const actions: SiteAction[] = [
      {
        op: "place_block",
        ref: "cabin",
        type: "cabin",
        name: "Guest cabin",
        where: { near: { of: "h1", dir: "east", gap: 20 } },
      },
      { op: "level_pad", under: "cabin", margin: 2 },
      {
        op: "dig",
        kind: "pond",
        where: { near: { of: "h1", dir: "south", gap: 25 } },
        shape: { kind: "ellipse", w: 20, d: 14 },
        depth: 2,
      },
      {
        op: "plant_trees",
        kind: "conifer",
        where: { near: { of: "h1", dir: "north", gap: 8 } },
        shape: { w: 40, d: 4 },
      },
    ];
    const out = await applyActions(
      actions,
      { blocks: [house], landEdits: [] },
      { base: slope, parcel: PARCEL },
    );
    expect(out.problems).toEqual([]);
    const cabin = out.blocks.find((b) => b.type === "cabin")!;
    expect(cabin.plan!.name).toBe("Guest cabin");
    const cabinW = outsideSize(cabin.plan!).w;
    expect(cabin.position[0]).toBeCloseTo(size.w / 2 + 20 + cabinW / 2);
    expect(out.landEdits.map((e) => e.type)).toEqual(["level", "dig", "plant"]);
    const pad = out.landEdits[0];
    expect(pad.shape.x).toBeCloseTo(cabin.position[0]);
    expect(pad.shape.w).toBeCloseTo(cabinW + 4);
    const pond = out.landEdits[1];
    expect(pond.type === "dig" && pond.water_y).not.toBeNull();
    expect(out.done[0]).toMatch(/^Placed Guest cabin/);
    expect(out.done[2]).toMatch(
      /Dug a 20 × 14 m pond, 2 m deep: \d+ m³ of soil, holding \d+ m³ of water\./,
    );
    expect(out.done[3]).toMatch(/Planted windbreak/);

    const removed = await applyActions(
      [
        { op: "remove_edit", id: pond.id },
        { op: "remove_block", id: cabin.id },
      ],
      out,
      { base: slope, parcel: PARCEL },
    );
    // The cabin's level pad goes with it.
    expect(removed.landEdits.map((e) => e.type)).toEqual(["plant"]);
    expect(removed.blocks.map((b) => b.id)).toEqual(["h1"]);
    expect(removed.done).toContain("Removed the level pad it stood on.");

    // Moved 20 m north from where it stands (not from the site point), its pad with it.
    const moved = await applyActions(
      [{ op: "move_block", id: cabin.id, by: { dir: "north", m: 20 } }],
      out,
      { base: slope, parcel: PARCEL },
    );
    const after = moved.blocks.find((b) => b.id === cabin.id)!;
    expect(after.position[0]).toBeCloseTo(cabin.position[0]);
    expect(after.position[2]).toBeCloseTo(cabin.position[2] - 20);
    const newPad = moved.landEdits.find((e) => e.type === "level")!;
    expect(newPad.shape.z).toBeCloseTo(after.position[2]);
    expect(moved.landEdits.filter((e) => e.type === "level")).toHaveLength(1);
    expect(moved.done[0]).toMatch(/Moved .* 20 m north/);
  });

  it("designs a building through the designer, or says it used the template", async () => {
    const drafted = { ...TEMPLATES.house(), name: "Drafted" };
    const ok = await applyActions(
      [{ op: "place_block", type: "house", design: "3 bedrooms", where: { x: 40, z: 0 } }],
      { blocks: [], landEdits: [] },
      { base: flat, parcel: PARCEL, design: async () => drafted },
    );
    expect(ok.blocks[0].plan!.name).toBe("Drafted");
    const fallback = await applyActions(
      [{ op: "place_block", type: "house", design: "3 bedrooms", where: { x: 40, z: 0 } }],
      { blocks: [], landEdits: [] },
      { base: flat, parcel: PARCEL, design: async () => null },
    );
    expect(fallback.problems[0]).toMatch(
      /Couldn't draft "3 bedrooms"; used the standard house plan/,
    );
  });

  it("flags what breaks the checks: outside the parcel, overlaps, setbacks, steep ground", async () => {
    const out = await applyActions(
      [
        { op: "place_block", type: "cabin", where: { x: 98, z: 0 } },
        { op: "place_block", type: "workshop", where: { x: 2, z: 0 } },
        { op: "place_block", type: "well", where: { x: -40, z: 40 } },
        {
          op: "place_block",
          type: "septic",
          where: { near: { of: "site", dir: "southwest", gap: 30 } },
        },
        { op: "dig", kind: "pond", where: { x: 99, z: 99 }, shape: { w: 10, d: 10 }, depth: 1 },
        { op: "move_block", id: "nope", where: { x: 0, z: 0 } },
      ],
      { blocks: [house], landEdits: [] },
      { base: (x, z) => (Math.abs(x) > 150 || Math.abs(z) > 150 ? null : -z / 3), parcel: PARCEL },
    );
    const text = out.problems.join("\n");
    expect(text).toMatch(/cabin reaches outside the parcel/i);
    expect(text).toMatch(/overlaps/);
    // Too steep there to hold water: it's a dug basin.
    expect(text).toMatch(/Dug basin reaches outside the parcel/);
    expect(text).toMatch(/No block nope to move/);
    expect(out.problems.some((p) => /well/i.test(p) && /septic|tank|field/i.test(p))).toBe(true);
    expect(out.notes.some((n) => /The ground falls/.test(n))).toBe(true);
  });

  it("skips edits off the detailed land", async () => {
    const out = await applyActions(
      [{ op: "raise", where: { x: 500, z: 0 }, shape: { w: 10, d: 4 }, height: 1 }],
      { blocks: [], landEdits: [] },
      { base: (x) => (x > 200 ? null : 0), parcel: null },
    );
    expect(out.landEdits).toEqual([]);
    expect(out.problems).toEqual(["Berm is off the detailed land; skipped."]);
  });
});

describe("what the model is shown", () => {
  it("lists footprints, edits and the ground with its slope", () => {
    const ctx = editContext({
      blocks: [house],
      landEdits: [],
      parcel: PARCEL,
      heightAt: slope,
      source: "USGS",
    });
    expect(ctx.blocks[0]).toMatchObject({
      id: "h1",
      type: "house",
      x: 0,
      z: 0,
      w: Math.round(size.w * 10) / 10,
    });
    expect(ctx.terrain).toHaveLength(49);
    expect(ctx.terrain[0].slope_pct).toBeCloseTo(10);
    expect(ctx.terrain_source).toBe("USGS");
  });
});

describe("pads", () => {
  it("flags a pad that misses part of the building it was meant for", async () => {
    const out = await applyActions(
      [{ op: "level_pad", where: { x: 3, z: 0 }, shape: { w: 6, d: 6 } }],
      { blocks: [house], landEdits: [] },
      { base: slope, parcel: PARCEL },
    );
    expect(out.problems.some((p) => /covers only part of/.test(p))).toBe(true);
    const under = await applyActions(
      [{ op: "level_pad", under: "h1", margin: 2 }],
      { blocks: [house], landEdits: [] },
      { base: slope, parcel: PARCEL },
    );
    expect(under.problems).toEqual([]);
  });
});

describe("existing buildings", () => {
  const mapped = {
    id: "52550794",
    occupancy: "Residential",
    use: "Single Family Dwelling",
    outbuilding: null,
    height_m: null,
    area_m2: 120,
    footprint: [] as [number, number][],
    imagery_date: "2024-09-24",
    made_by: "ORNL",
    ring: [
      [50, -5],
      [62, -5],
      [62, 5],
      [50, 5],
    ] as [number, number][],
    x: 56,
    z: 0,
  };

  it("brings a mapped building in and adds a storey, only when its storeys are known", async () => {
    const out = await applyActions(
      [
        { op: "adopt_existing", ref: "old", structure_id: "52550794", storeys: 1 },
        { op: "change_existing", id: "old", add_storeys: 1 },
      ],
      { blocks: [], landEdits: [] },
      { base: flat, parcel: PARCEL, structures: [mapped], structureSource: "FEMA" },
    );
    const b = out.blocks[0];
    expect(b.type).toBe("existing");
    expect(b.existing).toMatchObject({ storeys: 1, added_storeys: 1, structure_id: "52550794" });
    expect(b.existing!.footprint[0]).toEqual([-6, -5]);
    expect(out.done[1]).toMatch(/1 to 2, about 120 m² of new floor/);
    expect(out.notes[0]).toMatch(/structural engineer/);

    const unknown = await applyActions(
      [
        { op: "adopt_existing", ref: "old", structure_id: "52550794" },
        { op: "change_existing", id: "old", add_storeys: 1 },
      ],
      { blocks: [], landEdits: [] },
      { base: flat, parcel: PARCEL, structures: [mapped] },
    );
    expect(unknown.problems[0]).toMatch(/storeys aren't known/);
    expect(blockExtent(unknown.blocks[0])).toMatchObject({ x: 56, z: 0, halfW: 6, halfD: 5 });
  });
});

describe("driveways, surfaces and fences", () => {
  it("runs a drive from the nearest mapped road to the house, graded", async () => {
    // A road 80 m south of the house, running east-west; the ground falls south.
    const road: [number, number][] = [
      [-200, 80],
      [200, 80],
    ];
    const out = await applyActions(
      [{ op: "grade_drive", to: "h1", surface: "gravel", max_grade_pct: 12 }] as SiteAction[],
      { blocks: [house], landEdits: [] },
      { base: slope, parcel: PARCEL, roads: [road] },
    );
    const drive = out.landEdits[0];
    expect(drive.type).toBe("drive");
    const pts = drive.shape.points!;
    // Starts on the road straight south of the house, ends a metre off the house's south wall.
    expect(drive.shape.x).toBeCloseTo(0);
    expect(drive.shape.z).toBeCloseTo(80);
    expect(drive.shape.z + pts[pts.length - 1][1]).toBeCloseTo(size.d / 2 + 1);
    expect(out.done[0]).toMatch(/from the nearest mapped road, steepest 10/);
    expect(out.problems).toEqual([]);
  });

  it("starts at the parcel line when no road is known, and says so", async () => {
    const out = await applyActions(
      [{ op: "grade_drive", to: "h1" }] as SiteAction[],
      { blocks: [house], landEdits: [] },
      { base: flat, parcel: PARCEL },
    );
    expect(out.done[0]).toMatch(/nearest parcel line/);
  });

  it("lays a patio beside the house and fences the house and the parcel", async () => {
    const out = await applyActions(
      [
        {
          op: "lay_surface",
          material: "paving",
          where: { near: { of: "h1", dir: "south", gap: 0 } },
          shape: { w: 8, d: 4 },
        },
        { op: "build_fence", kind: "rail", around: "h1", margin: 5 },
        { op: "build_fence", kind: "deer", around: "parcel" },
      ] as SiteAction[],
      { blocks: [house], landEdits: [] },
      { base: flat, parcel: PARCEL },
    );
    expect(out.landEdits.map((e) => e.type)).toEqual(["surface", "fence", "fence"]);
    expect(out.done[0]).toMatch(/Laid paving \/ patio over 8 × 4 m \(32 m²\)/);
    // Round the house 5 m out: (w + 10) and (d + 10) on each side.
    expect(out.done[1]).toContain(
      `${Math.round(2 * (size.w + 10) + 2 * (size.d + 10))} m of split rail`,
    );
    expect(out.done[2]).toContain("800 m of deer fence");
    expect(out.problems.filter((p) => /outside the parcel/.test(p))).toEqual([]);
  });
});

describe("notes and a shared road", () => {
  it("pins a note beside the house and makes a drive the lots' shared road", async () => {
    const out = await applyActions(
      [
        {
          op: "pin_note",
          text: "Old well head here\nCap before digging",
          where: { near: { of: "h1", dir: "east", gap: 5 } },
        },
        { op: "grade_drive", to: "h1", shared: true },
      ] as SiteAction[],
      { blocks: [house], landEdits: [] },
      { base: flat, parcel: PARCEL },
    );
    const [note, drive] = out.landEdits;
    expect(note.type).toBe("note");
    expect(note.type === "note" && note.text).toBe("Old well head here\nCap before digging");
    expect(note.shape.x).toBeGreaterThan(size.w / 2);
    expect(drive.type === "drive" && drive.serves_lots).toBe(true);
    expect(out.done[0]).toBe("Pinned a note: “Old well head here”.");
  });
});

describe("swales and pools", () => {
  it("digs a swale along points and a filled pool", async () => {
    const out = await applyActions(
      [
        {
          op: "dig_swale",
          along: [
            { x: -30, z: 40 },
            { x: 30, z: 40 },
          ],
          depth: 0.3,
        },
        { op: "dig", kind: "pool", where: { x: 30, z: -30 }, shape: { w: 10, d: 5 }, depth: 1.6 },
      ] as SiteAction[],
      { blocks: [house], landEdits: [] },
      { base: slope, parcel: PARCEL },
    );
    const [swale, pool] = out.landEdits;
    expect(swale.type === "swale" && swale.depth).toBe(0.3);
    expect(out.done[0]).toMatch(/^Dug a 60 m swale: .* of soil/);
    expect(pool.type === "dig" && pool.water_y).not.toBeNull();
    expect(pool.name).toBe("Pool");
    expect(out.done[1]).toMatch(/pool, 1.6 m deep.*holding/);
  });
});

describe("well and septic", () => {
  it("warns when a placed well is within 100 ft of a septic system", async () => {
    const out = await applyActions(
      [
        { op: "place_block", type: "septic", where: { x: 0, z: 30 } },
        { op: "place_block", type: "well", where: { x: 10, z: 30 } },
      ],
      { blocks: [], landEdits: [] },
      { base: flat, parcel: PARCEL },
    );
    expect(out.problems.some((p) => /10 m from .*100 ft \(30 m\)/.test(p))).toBe(true);
  });
});

describe("big solar arrays", () => {
  it("split into rows spaced for the winter noon sun", async () => {
    const out = await applyActions(
      [{ op: "place_block", type: "solar_row", kw: 10, where: { x: 0, z: 40 } }],
      { blocks: [], landEdits: [] },
      { base: flat, parcel: PARCEL, lat: 34.5 },
    );
    const rows = out.blocks.filter((b) => b.type === "solar_row");
    expect(rows).toHaveLength(3);
    expect(rows.reduce((s, b) => s + (b.kw ?? 0), 0)).toBeCloseTo(10, 1);
    const pitch = rowPitch(34.5);
    // At 34.5° N the noon sun on the shortest day is 32° up: the 0.96 m rise casts 1.5 m.
    expect(pitch.m).toBeCloseTo(2.065 + 0.963 / Math.tan((32.06 * Math.PI) / 180), 1);
    expect(rows[1].position[2]).toBeCloseTo(40 - pitch.m, 5); // the next row is north
    expect(out.done[0]).toMatch(/10 kW of solar as 3 rows/);
    expect(rowPitch(undefined).why).toMatch(/check winter shading/);
  });
});
