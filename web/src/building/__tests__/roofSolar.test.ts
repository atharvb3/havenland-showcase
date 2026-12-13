import { describe, expect, it } from "vitest";
import { attic, pitchForLoft } from "../attic";
import { PANEL, roofSolar } from "../roofSolar";
import { cabinPlan } from "../templates";

describe("solar on the roof", () => {
  it("fills the south face of a gable and leaves the north", () => {
    const faces = roofSolar(cabinPlan(), 0, 35);
    expect(faces).toHaveLength(2);
    const south = faces.find((f) => Math.abs(f.azimuthDeg - 180) < 1)!;
    const north = faces.find((f) => f.azimuthDeg < 1 || f.azimuthDeg > 359)!;
    expect(south.tiltDeg).toBeCloseTo(30);
    expect(south.sunny).toBe(true);
    expect(north.sunny).toBe(false);
    expect(north.panels).toBe(0);
    // The south face is 9.2 m along by 4.2 m up the slope: one row of seven, after setbacks.
    expect(south.panels).toBe(7);
    expect(south.panels * PANEL.w * PANEL.h).toBeLessThan(south.areaM2);
    expect(south.kw).toBeCloseTo(south.panels * PANEL.kw);
  });

  it("turns with the building, and fills a flat roof", () => {
    const faces = roofSolar(cabinPlan(), Math.PI / 2, 35);
    expect(faces.map((f) => Math.round(f.azimuthDeg)).sort((a, b) => a - b)).toEqual([90, 270]);
    expect(faces.every((f) => f.sunny)).toBe(true);
    const flat = cabinPlan();
    flat.roof = { ...flat.roof, type: "flat", pitch_deg: 0 };
    const [f] = roofSolar(flat, 0, 35);
    expect(f.tiltDeg).toBeCloseTo(0);
    expect(f.panels).toBeGreaterThan(15);
  });
});

describe("room under the roof", () => {
  it("measures the attic floor with 7 ft and 5 ft of headroom", () => {
    const a = attic(cabinPlan()); // 6 m deep under a 30° gable
    // Peak: half the depth (to the outer faces) × tan 30° ≈ 1.8 m: no room to stand.
    expect(a.peakM).toBeCloseTo((6 / 2 + 0.1) * Math.tan(Math.PI / 6), 1);
    expect(a.fullM2).toBe(0);
    expect(a.habitable).toBe(false);
    const steep = attic({ ...cabinPlan(), roof: { ...cabinPlan().roof, pitch_deg: 45 } });
    expect(steep.fullM2).toBeGreaterThan(0);
    expect(steep.lowM2).toBeGreaterThan(steep.fullM2);
    expect(attic({ ...cabinPlan(), roof: { ...cabinPlan().roof, type: "flat" } }).lowM2).toBe(0);
  });

  it("finds the least pitch for a habitable loft", () => {
    const p = pitchForLoft(cabinPlan(), 15)!;
    expect(p).toBeGreaterThan(30);
    const a = attic({ ...cabinPlan(), roof: { ...cabinPlan().roof, pitch_deg: p } });
    expect(a.habitable && a.lowM2 >= 15).toBe(true);
    expect(pitchForLoft(cabinPlan(), 1000)).toBeNull();
  });
});

describe("sun through the windows", () => {
  it("puts the south glass in sun longest in winter, the north glass in summer", async () => {
    const { daylight, sunAt } = await import("../daylight");
    // Solar noon on the equinox at 40° N: the sun due south, 50° up.
    const noon = sunAt(40, 80, 0);
    expect(noon.azDeg).toBeCloseTo(180, 0);
    expect(noon.altDeg).toBeCloseTo(50, 0);
    const rooms = daylight(cabinPlan(), 0, 40);
    const living = rooms.find((r) => r.room === "Living + kitchen")!; // south glass, west and north windows
    const bed = rooms.find((r) => r.room === "Bedroom")!; // north and east windows
    expect(living.hours[0]).toBeGreaterThan(5); // midwinter, through the south glass door
    expect(bed.hours[0]).toBeLessThan(living.hours[0]);
    // Every window gets sun at midsummer (the sun rises north of east).
    expect(rooms.every((r) => r.hours[2] > 0)).toBe(true);
  });
});

describe("the least electrical plan", () => {
  it("counts receptacles by the 12 ft rule, switches by doors, lights and alarms", async () => {
    const { electrical } = await import("../electrical");
    const e = electrical(cabinPlan());
    const living = e.rooms.find((r) => r.room === "Living + kitchen")!;
    const bath = e.rooms.find((r) => r.room === "Bath")!;
    // The 5 × 6 m living room: about 21 m of wall less its doors, one per 12 ft.
    expect(living.receptacles).toBeGreaterThanOrEqual(5);
    expect(living.receptacles).toBeLessThanOrEqual(6);
    expect(bath.receptacles).toBe(1);
    expect(e.lights).toBe(3);
    // One bedroom and one storey: two smoke alarms; front and back outdoor receptacles.
    expect(e.smokeAlarms).toBe(2);
    expect(e.outdoor).toBe(2);
    expect(e.receptacles).toBe(e.rooms.reduce((s, r) => s + r.receptacles, 0));
  });
});

describe("the electrical plan's symbols", () => {
  it("places what electrical() counts, inside the rooms and off the doorways", async () => {
    const { electrical, powerLayout } = await import("../electrical");
    const { clearRect, openingSpan } = await import("../plan");
    const plan = cabinPlan();
    const e = electrical(plan);
    const syms = powerLayout(plan, 0);
    const count = (k: string) => syms.filter((s) => s.kind === k).length;
    expect(count("receptacle") + count("gfci")).toBe(e.receptacles);
    expect(count("switch")).toBe(e.switches);
    expect(count("light")).toBe(e.lights);
    expect(count("smoke")).toBe(e.smokeAlarms);
    expect(count("outdoor")).toBe(e.outdoor);
    // The bath's one receptacle is ground-fault protected.
    expect(
      syms.find((s) => s.room === "Bath" && s.kind !== "light" && s.kind !== "switch")?.kind,
    ).toBe("gfci");
    for (const s of syms.filter((x) => x.kind !== "outdoor")) {
      const r = plan.rooms.find((x) => x.name === s.room)!;
      const c = clearRect(plan, r);
      expect(s.x).toBeGreaterThanOrEqual(c.x - 1e-6);
      expect(s.x).toBeLessThanOrEqual(c.x + c.w + 1e-6);
      expect(s.y).toBeGreaterThanOrEqual(c.y - 1e-6);
      expect(s.y).toBeLessThanOrEqual(c.y + c.d + 1e-6);
    }
    // No receptacle sits in a doorway.
    for (const s of syms.filter((x) => x.kind === "receptacle" || x.kind === "gfci")) {
      for (const o of plan.openings.filter((x) => x.type !== "window")) {
        const sp = openingSpan(plan, o)!;
        const along = sp.orient === "h" ? s.x : s.y;
        const across = sp.orient === "h" ? s.y : s.x;
        if (Math.abs(across - sp.at) < 0.3) expect(along < sp.from || along > sp.to).toBe(true);
      }
    }
  });
});
