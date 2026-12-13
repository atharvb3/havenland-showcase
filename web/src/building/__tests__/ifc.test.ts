import { writeFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { dms, ifcGuid, planToIfc } from "../ifc";
import { deriveWalls } from "../plan";
import { TEMPLATES } from "../templates";

const count = (ifc: string, entity: string) =>
  (ifc.match(new RegExp(`=${entity}\\(`, "g")) ?? []).length;

describe("IFC export", () => {
  const plan = TEMPLATES.house();
  const ifc = planToIfc(plan, {
    location: { lat: 34.5905, lon: -112.4235, elevationM: 1592 },
    siteName: "Granite Dells",
  });

  it("is an IFC4 STEP file with the spatial tree", () => {
    expect(ifc.startsWith("ISO-10303-21;")).toBe(true);
    expect(ifc).toContain("FILE_SCHEMA(('IFC4'));");
    expect(ifc.trimEnd().endsWith("END-ISO-10303-21;")).toBe(true);
    for (const e of ["IFCPROJECT", "IFCSITE", "IFCBUILDING", "IFCBUILDINGSTOREY", "IFCROOF"]) {
      expect(count(ifc, e)).toBe(1);
    }
    // The floor slab, and a roof slab per face of the hip roof.
    expect(count(ifc, "IFCSLAB")).toBe(1 + 4);
    expect(ifc).toContain(".HIP_ROOF.");
    expect(ifc).toContain("(34,35,25,800000)"); // 34.5905° N
    expect(ifc).toContain("(-112,-25,-24,-600000)"); // 112.4235° W
  });

  it("places the site on its UTM grid with a map conversion, only with a known elevation", () => {
    expect(ifc).toContain(
      "IFCPROJECTEDCRS('EPSG:32612','WGS 84 / UTM zone 12N','WGS84',$,'UTM','12N',",
    );
    const conv = ifc.match(
      /IFCMAPCONVERSION\(#\d+,#\d+,([^,]+),([^,]+),([^,]+),([^,]+),([^,]+),\$\)/,
    );
    expect(conv).not.toBeNull();
    const [e, n, h, ax, ay] = conv!.slice(1).map(Number);
    expect(e).toBeCloseTo(369_454.648, 3); // 34.5905 N, 112.4235 W in zone 12 (PROJ)
    expect(n).toBeCloseTo(3_828_553.358, 3);
    expect(h).toBe(1592);
    expect(Math.hypot(ax, ay)).toBeCloseTo(1, 5);
    expect(ay).toBeLessThan(0); // west of the zone's meridian: grid north lies west of true north
    const noHeight = planToIfc(plan, {
      location: { lat: 34.5905, lon: -112.4235, elevationM: null },
    });
    expect(count(noHeight, "IFCMAPCONVERSION")).toBe(0);
  });

  it("has a wall per derived wall, an opening and a filling per door and window", () => {
    const walls = deriveWalls(plan);
    expect(count(ifc, "IFCWALL")).toBe(walls.length);
    const openings = walls.reduce((n, w) => n + w.openings.length, 0);
    expect(count(ifc, "IFCOPENINGELEMENT")).toBe(openings);
    expect(count(ifc, "IFCRELVOIDSELEMENT")).toBe(openings);
    expect(count(ifc, "IFCDOOR") + count(ifc, "IFCWINDOW")).toBe(openings);
    expect(count(ifc, "IFCSPACE")).toBe(plan.rooms.length);
    for (const r of plan.rooms) expect(ifc).toContain(`'${r.name}'`);
  });

  it("numbers every entity once, in order, and only references ones that exist", () => {
    const ids = [...ifc.matchAll(/^#(\d+)=/gm)].map((m) => Number(m[1]));
    expect(ids).toEqual(ids.map((_, i) => i + 1));
    const refs = [...ifc.matchAll(/#(\d+)(?!=)/g)].map((m) => Number(m[1]));
    expect(Math.max(...refs)).toBeLessThanOrEqual(ids.length);
  });

  it("makes 22-character IFC GlobalIds, all different", () => {
    const ids = [...ifc.matchAll(/\('([0-9A-Za-z_$]{22})'/g)].map((m) => m[1]);
    expect(ids.length).toBeGreaterThan(50);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ifcGuid()).toMatch(/^[0-3][0-9A-Za-z_$]{21}$/);
    if (process.env.DXF_OUT) writeFileSync(`${process.env.DXF_OUT}/house.ifc`, ifc);
  });

  it("places a building where it stands on the land, turned like its block", () => {
    const placed = planToIfc(plan, { placement: { east: 12, south: -30, rotationY: Math.PI / 2 } });
    // Building at 12 m east, 30 m north; turned a quarter: its x axis points north.
    expect(placed).toMatch(/IFCCARTESIANPOINT\(\(12\.,30\.,0\.\)\)/);
    expect(placed).toContain("IFCDIRECTION((0.,1.,0.))");
    // The storey offsets the plan so its centre is on the spot.
    expect(placed).toContain(`IFCCARTESIANPOINT((${-plan.width / 2}.,${plan.depth / 2}.,0.))`);
  });

  it("fills gable ends up to the roof, and sizes the slab to the walls' outside face", () => {
    const cabin = TEMPLATES.cabin(); // 30° gable, ridge east-west: gables on the east and west
    const out = planToIfc(cabin);
    expect(count(out, "IFCWALL")).toBe(deriveWalls(cabin).length);
    expect(out).toContain("'Exterior wall, west (gable end)'");
    expect(out).toContain("'Exterior wall, east (gable end)'");
    // The apex: half the 6.2 m outside depth at 30°, over the 2.7 m wall.
    const apex = 2.7 + 3.1 * Math.tan(Math.PI / 6);
    expect(out).toContain(`IFCCARTESIANPOINT((3.,${Math.round(apex * 1e6) / 1e6}))`);
    // The floor slab: 8.2 x 6.2 m.
    expect(out).toMatch(/IFCRECTANGLEPROFILEDEF\(\.AREA\.,\$,#\d+,8\.2,6\.2\)/);
  });

  it("carries property and quantity sets, and each door's operation", () => {
    expect(count(ifc, "IFCPROPERTYSET")).toBeGreaterThan(plan.rooms.length);
    expect(ifc).toContain("'Qto_SpaceBaseQuantities'");
    expect(ifc).toContain("'Pset_WallCommon'");
    expect(ifc).toContain("'Qto_WallBaseQuantities'");
    // Bedroom 1's net floor area: 3.85 x 3.85 m clear.
    expect(ifc).toContain(
      `IFCQUANTITYAREA('NetFloorArea',$,$,${Math.round(3.85 * 3.85 * 1e6) / 1e6},$)`,
    );
    expect(ifc).toContain("IFCPROPERTYSINGLEVALUE('IsExternal',$,IFCBOOLEAN(.T.),$)");
    // The sliding glass door slides; hinged doors swing left or right, tagged with their marks.
    expect(ifc).toMatch(/IFCDOOR\('[^']+',\$,'Sliding glass door D1',.*\.SLIDING_TO_LEFT\./);
    expect(ifc).toMatch(/IFCDOOR\('[^']+',\$,'Door D2',.*'D2',.*\.SINGLE_SWING_RIGHT\./);
    expect(ifc).toMatch(/IFCDOOR\('[^']+',\$,'Door D4',.*\.SINGLE_SWING_LEFT\./);
  });
});

describe("compound angles", () => {
  it("keeps every part in range when the seconds round up", () => {
    expect(dms(-112.5)).toBe("(-112,-30,0,0)");
    // 10°59'59.9999999": the millionths round to a whole second, carried up to 11°.
    expect(dms(10 + 59 / 60 + 59.9999999 / 3600)).toBe("(11,0,0,0)");
    expect(dms(-(110 + 15 / 60 + 0.5 / 3600))).toBe("(-110,-15,0,-500000)");
    expect(dms(0)).toBe("(0,0,0,0)");
  });
});
