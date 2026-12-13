import { writeFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { Block } from "../../api/types";
import { planToDxf, siteToDxf } from "../dxf";
import { housePlan } from "../templates";

/** Entities in a DXF file as [type, {code: value}] (first value per code). */
function entities(dxf: string) {
  const lines = dxf.split("\n");
  const start = lines.indexOf("ENTITIES");
  const out: [string, Record<string, string>][] = [];
  for (let i = start + 1; i < lines.length - 1; i += 2) {
    const [code, value] = [lines[i].trim(), lines[i + 1]];
    if (code === "0") {
      if (value === "ENDSEC") break;
      out.push([value, {}]);
    } else if (out.length && !(code in out[out.length - 1][1])) {
      out[out.length - 1][1][code] = value;
    }
  }
  return out;
}

const plan = housePlan();
const block = (
  type: Block["type"],
  x: number,
  z: number,
  rot = 0,
  extra: Partial<Block> = {},
): Block => ({
  id: type + x,
  type,
  position: [x, 0, z],
  rotation_y: rot,
  scale: 1,
  ...extra,
});

describe("DXF export", () => {
  it("writes a floor plan with walls, a door swing per door, glazing and room labels", () => {
    const dxf = planToDxf(plan);
    expect(dxf.startsWith("0\nSECTION\n2\nHEADER")).toBe(true);
    expect(dxf.trimEnd().endsWith("0\nEOF")).toBe(true);
    const ents = entities(dxf);
    const doors = plan.openings.filter((o) => o.type === "door").length;
    expect(ents.filter(([t]) => t === "ARC")).toHaveLength(doors);
    // Walls are closed polylines, one per solid piece between openings.
    const walls = ents.filter(([t, e]) => t === "POLYLINE" && e["8"] === "A-WALL");
    expect(walls.length).toBeGreaterThan(8);
    expect(walls.every(([, e]) => e["70"] === "1")).toBe(true);
    expect(ents.some(([t, e]) => t === "LINE" && e["8"] === "A-GLAZ")).toBe(true);
    const texts = ents.filter(([t]) => t === "TEXT").map(([, e]) => e["1"]);
    for (const r of plan.rooms) expect(texts).toContain(r.name);
    expect(texts).toContain("14.8 m2 net"); // Bedroom 1, 3.85 x 3.85 m clear
    expect(dxf).not.toMatch(/[^\n -~]/); // R12: plain printable ASCII
    // North up: every wall vertex lies between y = -depth and 0 (plan y runs south).
    for (const [t, e] of ents) {
      if (t === "VERTEX" && e["8"] === "A-WALL") {
        expect(Number(e["20"])).toBeLessThanOrEqual(0.11);
        expect(Number(e["20"])).toBeGreaterThanOrEqual(-plan.depth - 0.11);
      }
    }
    if (process.env.DXF_OUT) writeFileSync(`${process.env.DXF_OUT}/house.dxf`, dxf);
  });

  it("outlines each room at its clear inside face, as a closed polyline", () => {
    const ents = entities(planToDxf(plan));
    const rooms = ents.filter(([t, e]) => t === "POLYLINE" && e["8"] === "A-AREA");
    expect(rooms).toHaveLength(plan.rooms.length);
    // Bedroom 1 (x 6-10, y 4-8 to the centrelines): inside faces at x 6.05-9.9, y 4.05-7.9.
    const verts = ents.filter(([t, e]) => t === "VERTEX" && e["8"] === "A-AREA");
    const pts = verts.map(([, e]) => `${e["10"]},${e["20"]}`);
    expect(pts).toEqual(
      expect.arrayContaining(["6.05,-4.05", "9.9,-4.05", "9.9,-7.9", "6.05,-7.9"]),
    );
  });

  it("dimensions the plan with DIMENSION entities, overall to the outside faces", () => {
    const dxf = planToDxf(plan);
    const dims = entities(dxf).filter(([t]) => t === "DIMENSION");
    expect(dims.length).toBeGreaterThan(6);
    const length = (e: Record<string, string>) =>
      Math.hypot(Number(e["14"]) - Number(e["13"]), Number(e["24"]) - Number(e["23"]));
    // The overall width and depth, 10.2 and 8.2 m outside.
    const lens = dims.map(([, e]) => Math.round(length(e) * 100) / 100);
    expect(lens).toEqual(expect.arrayContaining([10.2, 8.2]));
    // Every dimension draws from its own anonymous block, in the BLOCKS section.
    for (const [, e] of dims) expect(dxf).toContain(`BLOCK\n8\n0\n2\n${e["2"]}\n70\n1`);
    for (const table of ["LTYPE", "LAYER", "STYLE", "DIMSTYLE"]) {
      expect(dxf).toContain(`TABLE\n2\n${table}`);
    }
  });

  it("swings each door through a quarter turn from its hinge", () => {
    for (const [t, e] of entities(planToDxf(plan))) {
      if (t !== "ARC") continue;
      const sweep = (Number(e["51"]) - Number(e["50"]) + 360) % 360;
      expect(sweep).toBeCloseTo(90, 3);
    }
  });

  it("moves a door's hinge to the other jamb when the plan says so", () => {
    const arcs = (p: typeof plan) =>
      entities(planToDxf(p)).filter(([t, e]) => t === "ARC" && e["8"] === "A-DOOR");
    const id = plan.openings.find((o) => o.type === "door")!.id;
    const flipped = {
      ...plan,
      openings: plan.openings.map((o) => (o.id === id ? { ...o, hinge: "end" as const } : o)),
    };
    const before = arcs(plan).map(([, e]) => `${e["10"]},${e["20"]}`);
    const after = arcs(flipped).map(([, e]) => `${e["10"]},${e["20"]}`);
    // One arc centre (the hinge) moves by the door's width; the rest stay put.
    expect(after.filter((c) => !before.includes(c))).toHaveLength(1);
    for (const [, e] of arcs(flipped)) {
      expect((Number(e["51"]) - Number(e["50"]) + 360) % 360).toBeCloseTo(90, 3);
    }
  });

  it("places turned buildings, septic, well and the parcel on the site plan", () => {
    const blocks = [
      block("house", 10, -20, Math.PI / 2, { plan }),
      block("well", -30, 40),
      block("septic", 25, 30),
      block("solar_row", 0, 10, 0, { kw: 8 }),
    ];
    const ring: [number, number][] = [
      [-60, -60],
      [60, -60],
      [60, 60],
      [-60, 60],
    ];
    const dxf = siteToDxf(blocks, ring, "Granite Dells");
    const ents = entities(dxf);
    const prop = ents.filter(([, e]) => e["8"] === "C-PROP");
    expect(prop.filter(([t]) => t === "POLYLINE")).toHaveLength(1);
    expect(prop.filter(([t]) => t === "VERTEX")).toHaveLength(4);
    const texts = ents.filter(([t]) => t === "TEXT").map(([, e]) => e["1"]);
    expect(texts).toEqual(
      expect.arrayContaining(["Well", "Septic tank", "Drain field", "Solar 8 kW", "N", plan.name]),
    );
    // The house, turned a quarter, is centred on its block: north of the site (z -20 -> Y +20).
    const walls = ents.filter(([t, e]) => t === "VERTEX" && e["8"] === "A-WALL");
    const xs = walls.map(([, e]) => Number(e["10"]));
    const ys = walls.map(([, e]) => Number(e["20"]));
    expect((Math.min(...xs) + Math.max(...xs)) / 2).toBeCloseTo(10, 1);
    expect((Math.min(...ys) + Math.max(...ys)) / 2).toBeCloseTo(20, 1);
    // Turned 90°, the footprint is depth wide and width tall (to the walls' outside faces).
    expect(Math.max(...xs) - Math.min(...xs)).toBeCloseTo(plan.depth + 0.2, 1);
    expect(Math.max(...ys) - Math.min(...ys)).toBeCloseTo(plan.width + 0.2, 1);
    if (process.env.DXF_OUT) writeFileSync(`${process.env.DXF_OUT}/site.dxf`, dxf);
  });
});
