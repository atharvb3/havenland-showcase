import { toUtm } from "../parcel/utm";
import {
  clearRect,
  deriveWalls,
  FLOOR_DEPTH,
  floorName,
  levelElevation,
  levelPlans,
  outsideSize,
  roomArea,
  type BuildingPlan,
} from "./plan";
import { chainArea, dormerFaces, gableInfill, roofFaces, type P3 } from "./roof";
import { schedules } from "./schedules";
import { SLAB_M } from "./takeoff";

const ROOF_T = 0.15; // roof deck and covering, as one slab

/**
 * IFC4 export (ISO 10303-21 text) of a building plan, for BIM tools (Revit, ArchiCAD,
 * BlenderBIM/Bonsai, FreeCAD): a site (geo-referenced when a location is given), the building
 * and its ground floor, walls with real openings (gable ends filled up to the roof), doors and
 * windows filling them (with their schedule marks, and sliding doors as sliding), the floor
 * slab to the walls' outside face, the roof as a sloped slab per face, and a space per room
 * inside the wall faces. Walls, spaces, doors, windows and the slab carry the standard
 * property and quantity sets (Pset_*Common, Qto_*BaseQuantities).
 *
 * Plan coordinates run x east, y south; IFC's Y runs north, so y is negated. Metres.
 */

const B64 = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz_$";

/** A fresh IFC GlobalId: 128 random bits in IFC's 22-character base-64 form. */
export function ifcGuid(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  let n = 0n;
  for (const b of bytes) n = (n << 8n) | BigInt(b);
  let s = "";
  for (let i = 0; i < 22; i++) {
    s = B64[Number(n & 63n)] + s;
    n >>= 6n;
  }
  return s;
}

const num = (v: number) => {
  const s = (Math.round(v * 1e6) / 1e6).toString();
  return s.includes(".") || s.includes("e") ? s : `${s}.`;
};
/** IFC strings: single quotes doubled, non-ASCII as \X2\ hex escapes. */
const str = (s: string) =>
  `'${[...s]
    .map((c) => {
      const code = c.codePointAt(0)!;
      if (c === "'") return "''";
      if (c === "\\") return "\\\\";
      if (code < 0x20 || code > 0x7e)
        return `\\X2\\${code.toString(16).toUpperCase().padStart(4, "0")}\\X0\\`;
      return c;
    })
    .join("")}'`;

/** Degrees as IFC's compound angle: degrees, minutes, seconds, millionths of a second. */
const round3 = (v: number) => Math.round(v * 1000) / 1000;

export function dms(deg: number): string {
  const sign = deg < 0 ? -1 : 1;
  // Rounded once, in millionths of a second, so a part never reaches its limit (60 s, 1e6).
  let u = Math.round(Math.abs(deg) * 3600e6);
  const d = Math.floor(u / 3600e6);
  u -= d * 3600e6;
  const m = Math.floor(u / 60e6);
  u -= m * 60e6;
  const s = Math.floor(u / 1e6);
  u -= s * 1e6;
  return `(${[d, m, s, u].map((x) => (sign * x) | 0 || 0).join(",")})`;
}

class Step {
  private lines: string[] = [];
  add(entity: string): string {
    this.lines.push(`#${this.lines.length + 1}=${entity};`);
    return `#${this.lines.length}`;
  }
  text(name: string): string {
    const now = new Date().toISOString().slice(0, 19);
    return [
      "ISO-10303-21;",
      "HEADER;",
      "FILE_DESCRIPTION(('ViewDefinition [ReferenceView_V1.2]'),'2;1');",
      `FILE_NAME(${str(name)},'${now}',(''),(''),'Havenland','Havenland','');`,
      "FILE_SCHEMA(('IFC4'));",
      "ENDSEC;",
      "DATA;",
      ...this.lines,
      "ENDSEC;",
      "END-ISO-10303-21;",
      "",
    ].join("\n");
  }
}

export interface IfcOptions {
  /** Where the site point is, for the site's reference latitude and longitude. */
  location?: { lat: number; lon: number; elevationM?: number | null } | null;
  siteName?: string;
  /**
   * Where the building stands from the site point: metres east and south (the land frame) and
   * its turn about the vertical (radians, as layout blocks store it). The plan is centred there.
   */
  placement?: { east: number; south: number; rotationY: number } | null;
}

export function planToIfc(plan: BuildingPlan, opts: IfcOptions = {}): string {
  const f = new Step();
  const pt = (x: number, y: number, z: number) =>
    f.add(`IFCCARTESIANPOINT((${num(x)},${num(y)},${num(z)}))`);
  const pt2 = (x: number, y: number) => f.add(`IFCCARTESIANPOINT((${num(x)},${num(y)}))`);
  const origin = pt(0, 0, 0);
  const zAxis = f.add("IFCDIRECTION((0.,0.,1.))");
  const xAxis = f.add("IFCDIRECTION((1.,0.,0.))");
  const world = f.add(`IFCAXIS2PLACEMENT3D(${origin},${zAxis},${xAxis})`);
  const north = f.add("IFCDIRECTION((0.,1.))");
  const ctx = f.add(`IFCGEOMETRICREPRESENTATIONCONTEXT($,'Model',3,1.E-05,${world},${north})`);
  const body = f.add(
    `IFCGEOMETRICREPRESENTATIONSUBCONTEXT('Body','Model',*,*,*,*,${ctx},$,.MODEL_VIEW.,$)`,
  );
  const units = [
    "IFCSIUNIT(*,.LENGTHUNIT.,$,.METRE.)",
    "IFCSIUNIT(*,.AREAUNIT.,$,.SQUARE_METRE.)",
    "IFCSIUNIT(*,.VOLUMEUNIT.,$,.CUBIC_METRE.)",
    "IFCSIUNIT(*,.PLANEANGLEUNIT.,$,.RADIAN.)",
  ].map((u) => f.add(u));
  const unitSet = f.add(`IFCUNITASSIGNMENT((${units.join(",")}))`);
  const project = f.add(
    `IFCPROJECT('${ifcGuid()}',$,${str(plan.name)},${str("Havenland concept plan, not for construction")},$,$,$,(${ctx}),${unitSet})`,
  );

  const placeAt = (rel: string | null, x = 0, y = 0, z = 0, turn = 0) => {
    const dir =
      turn === 0
        ? xAxis
        : f.add(`IFCDIRECTION((${num(Math.cos(turn))},${num(Math.sin(turn))},0.))`);
    const axis = f.add(`IFCAXIS2PLACEMENT3D(${pt(x, y, z)},${zAxis},${dir})`);
    return f.add(`IFCLOCALPLACEMENT(${rel ?? "$"},${axis})`);
  };
  const loc = opts.location;
  const sitePlace = placeAt(null);
  const site = f.add(
    `IFCSITE('${ifcGuid()}',$,${str(opts.siteName ?? "Site")},$,$,${sitePlace},$,$,.ELEMENT.,` +
      `${loc ? dms(loc.lat) : "$"},${loc ? dms(loc.lon) : "$"},${loc?.elevationM != null ? num(loc.elevationM) : "$"},$,$)`,
  );
  // Map conversion (IFC4): the site point in its UTM zone, so BIM and GIS tools can place the
  // model on the map grid. The model's +Y is true north; true east lies at the grid convergence
  // from grid east. Scale is left at its default 1 (IFC's Scale is a units factor, not the
  // projection's scale factor). Written only with a known elevation (OrthogonalHeight is
  // required, and a made-up 0 would misplace the model).
  if (loc && loc.elevationM != null) {
    const u = toUtm(loc.lat, loc.lon);
    const hemi = u.north ? "N" : "S";
    const crs = f.add(
      `IFCPROJECTEDCRS('EPSG:${u.epsg}','WGS 84 / UTM zone ${u.zone}${hemi}','WGS84',$,'UTM','${u.zone}${hemi}',${units[0]})`,
    );
    f.add(
      `IFCMAPCONVERSION(${ctx},${crs},${num(round3(u.easting))},${num(round3(u.northing))},${num(loc.elevationM)},` +
        `${num(Math.cos(u.convergence))},${num(Math.sin(u.convergence))},$)`,
    );
  }
  // The building at its spot (IFC: X east, Y north; a block's turn is counter-clockwise from
  // above), and the storey shifted so the plan's centre sits on it.
  const at = opts.placement;
  const buildingPlace = placeAt(sitePlace, at?.east ?? 0, -(at?.south ?? 0), 0, at?.rotationY ?? 0);
  const building = f.add(
    `IFCBUILDING('${ifcGuid()}',$,${str(plan.name)},$,$,${buildingPlace},$,$,.ELEMENT.,$,$,$)`,
  );
  // One IfcBuildingStorey per floor, at its finished floor level.
  const levels = levelPlans(plan);
  const storeyPlaces = levels.map((_, k) =>
    at
      ? placeAt(buildingPlace, -plan.width / 2, plan.depth / 2, levelElevation(plan, k))
      : placeAt(buildingPlace, 0, 0, levelElevation(plan, k)),
  );
  const storeyIds = levels.map((_, k) =>
    f.add(
      `IFCBUILDINGSTOREY('${ifcGuid()}',$,${str(floorName(k))},$,$,${storeyPlaces[k]},$,$,.ELEMENT.,${num(levelElevation(plan, k))})`,
    ),
  );
  f.add(`IFCRELAGGREGATES('${ifcGuid()}',$,$,$,${project},(${site}))`);
  f.add(`IFCRELAGGREGATES('${ifcGuid()}',$,$,$,${site},(${building}))`);
  f.add(`IFCRELAGGREGATES('${ifcGuid()}',$,$,$,${building},(${storeyIds.join(",")}))`);

  /** A box: a w x d rectangle centred at (cx, cy), extruded up by h from z. */
  const box = (cx: number, cy: number, z: number, w: number, d: number, h: number) => {
    const p2 = f.add(`IFCAXIS2PLACEMENT2D(${pt2(cx, cy)},$)`);
    const profile = f.add(`IFCRECTANGLEPROFILEDEF(.AREA.,$,${p2},${num(w)},${num(d)})`);
    const pos = f.add(`IFCAXIS2PLACEMENT3D(${pt(0, 0, z)},${zAxis},${xAxis})`);
    const solid = f.add(`IFCEXTRUDEDAREASOLID(${profile},${pos},${zAxis},${num(h)})`);
    const rep = f.add(`IFCSHAPEREPRESENTATION(${body},'Body','SweptSolid',(${solid}))`);
    return f.add(`IFCPRODUCTDEFINITIONSHAPE($,$,(${rep}))`);
  };

  // Property and quantity sets (IFC4 standard names), attached to one element each.
  const props = (target: string, name: string, values: [string, string][]) => {
    const ps = values.map(([k, v]) => f.add(`IFCPROPERTYSINGLEVALUE(${str(k)},$,${v},$)`));
    const set = f.add(`IFCPROPERTYSET('${ifcGuid()}',$,${str(name)},$,(${ps.join(",")}))`);
    f.add(`IFCRELDEFINESBYPROPERTIES('${ifcGuid()}',$,$,$,(${target}),${set})`);
  };
  const quantities = (
    target: string,
    name: string,
    values: [string, "L" | "A" | "V", number][],
  ) => {
    const kind = { L: "IFCQUANTITYLENGTH", A: "IFCQUANTITYAREA", V: "IFCQUANTITYVOLUME" };
    const qs = values.map(([k, t, v]) => f.add(`${kind[t]}(${str(k)},$,$,${num(v)},$)`));
    const set = f.add(`IFCELEMENTQUANTITY('${ifcGuid()}',$,${str(name)},$,$,(${qs.join(",")}))`);
    f.add(`IFCRELDEFINESBYPROPERTIES('${ifcGuid()}',$,$,$,(${target}),${set})`);
  };
  const bool = (v: boolean) => `IFCBOOLEAN(${v ? ".T." : ".F."})`;
  const label = (v: string) => `IFCLABEL(${str(v)})`;
  const ident = (v: string) => `IFCIDENTIFIER(${str(v)})`;

  const h = plan.wall_height;
  const sched = schedules(plan);
  const marks = new Map([...sched.doors, ...sched.windows].map((o) => [o.id, o]));
  // The roof and gable infill on the top storey, in its own frame.
  const topPlan = levels[levels.length - 1];
  const infill = new Map(gableInfill(topPlan).map((g) => [g.wall, g.chain]));
  const south = f.add("IFCDIRECTION((0.,-1.,0.))");
  const west = f.add("IFCDIRECTION((-1.,0.,0.))");
  const top = levels.length - 1;
  levels.forEach((lv, k) => {
    const storeyPlace = storeyPlaces[k];
    const storey = storeyIds[k];
    const contained: string[] = [];
    for (const w of deriveWalls(lv)) {
      // The wall's elevation (along its line, up), extruded through its thickness: a rectangle,
      // or with the gable or shed-end infill on top, filling the wall to the roof.
      const a = w.solidFrom;
      const b = w.solidTo;
      const chain = k === top ? (infill.get(w.id as "ext-n") ?? null) : null;
      let outline: [number, number][] = [
        [a, 0],
        [b, 0],
        [b, h],
      ];
      if (chain) outline.push(...[...chain].reverse());
      outline.push([a, h]);
      outline = outline.filter(
        (p, i) => i === 0 || Math.hypot(p[0] - outline[i - 1][0], p[1] - outline[i - 1][1]) > 1e-6,
      );
      const pts = outline.map(([u, v]) => pt2(u, v));
      const poly = f.add(`IFCPOLYLINE((${[...pts, pts[0]].join(",")}))`);
      const profile = f.add(`IFCARBITRARYCLOSEDPROFILEDEF(.AREA.,$,${poly})`);
      // Profile x runs along the wall (plan x east, or plan y south = IFC -Y), profile y up; the
      // extrusion goes from one face of the wall to the other.
      const t = w.thickness;
      const pos =
        w.orient === "h"
          ? f.add(`IFCAXIS2PLACEMENT3D(${pt(0, -w.at + t / 2, 0)},${south},${xAxis})`)
          : f.add(`IFCAXIS2PLACEMENT3D(${pt(w.at + t / 2, 0, 0)},${west},${south})`);
      const solid = f.add(`IFCEXTRUDEDAREASOLID(${profile},${pos},${zAxis},${num(t)})`);
      const rep = f.add(`IFCSHAPEREPRESENTATION(${body},'Body','SweptSolid',(${solid}))`);
      const shape = f.add(`IFCPRODUCTDEFINITIONSHAPE($,$,(${rep}))`);
      const side = { "ext-n": "north", "ext-s": "south", "ext-e": "east", "ext-w": "west" }[w.id];
      const name = side
        ? `Exterior wall, ${side}${chain ? (plan.roof.type === "gable" ? " (gable end)" : " (to the roof)") : ""}`
        : "Interior wall";
      const wall = f.add(
        `IFCWALL('${ifcGuid()}',$,${str(name)},$,$,${placeAt(storeyPlace)},${shape},$,.STANDARD.)`,
      );
      contained.push(wall);
      const gross = (b - a) * h + (chain ? chainArea(chain) : 0);
      const holes = w.openings.reduce((s, o) => s + (o.end - o.start) * (o.head - o.sill), 0);
      props(wall, "Pset_WallCommon", [
        ["IsExternal", bool(w.exterior)],
        ["Reference", ident(w.exterior ? "Exterior 200 mm" : "Interior 100 mm")],
      ]);
      quantities(wall, "Qto_WallBaseQuantities", [
        ["Length", "L", b - a],
        ["Width", "L", t],
        ["Height", "L", Math.max(...outline.map((p) => p[1]))],
        ["GrossSideArea", "A", gross],
        ["NetSideArea", "A", gross - holes],
      ]);
      for (const o of w.openings) {
        const oa = w.from + o.start;
        const ob = w.from + o.end;
        const om = (oa + ob) / 2;
        const ow = ob - oa;
        const oh = o.head - o.sill;
        const cut = w.thickness + 0.1; // a little past both faces, so the void cuts clean through
        const voidShape =
          w.orient === "h"
            ? box(om, -w.at, o.sill, ow, cut, oh)
            : box(w.at, -om, o.sill, cut, ow, oh);
        const opening = f.add(
          `IFCOPENINGELEMENT('${ifcGuid()}',$,'Opening',$,$,${placeAt(storeyPlace)},${voidShape},$,.OPENING.)`,
        );
        f.add(`IFCRELVOIDSELEMENT('${ifcGuid()}',$,$,$,${wall},${opening})`);
        const s = marks.get(o.id);
        const mark = s?.mark ?? "";
        let fill: string;
        if (o.type === "window") {
          // The window itself: a panel 5 cm thick in the middle of the wall.
          const panel =
            w.orient === "h"
              ? box(om, -w.at, o.sill, ow, 0.05, oh)
              : box(w.at, -om, o.sill, 0.05, ow, oh);
          fill = f.add(
            `IFCWINDOW('${ifcGuid()}',$,${str(`Window ${mark}`.trim())},$,$,${placeAt(storeyPlace)},${panel},${str(mark)},${num(oh)},${num(ow)},.WINDOW.,.SINGLE_PANEL.,$)`,
          );
          props(fill, "Pset_WindowCommon", [
            ["Reference", ident(mark)],
            ["IsExternal", bool(w.exterior)],
          ]);
        } else {
          // Doors are placed in their own frame, as IFC defines a door's operation: x along the
          // wall, y the way it swings (into the room it's anchored to), so LEFT/RIGHT is the hinge
          // side seen looking along +y, the same hand as the door schedule.
          const anchor = lv.openings.find((x) => x.id === o.id)!;
          const into = anchor.side === "n" || anchor.side === "w" ? 1 : -1; // + plan y / + plan x
          const swing: [number, number] = w.orient === "h" ? [0, -into] : [into, 0]; // IFC X, Y
          const turn = Math.atan2(-swing[0], swing[1]);
          const [cx, cy] = w.orient === "h" ? [om, -w.at] : [w.at, -om];
          const place = placeAt(storeyPlace, cx, cy, o.sill, turn);
          const panel = box(0, 0, 0, ow, 0.05, oh);
          const sliding = o.type === "glass_door";
          const overhead = o.type === "garage_door";
          const name = sliding ? "Sliding glass door" : overhead ? "Garage door" : "Door";
          // IFC4 has no sectional overhead operation: a garage door's is user-defined.
          fill = f.add(
            `IFCDOOR('${ifcGuid()}',$,${str(`${name} ${mark}`.trim())},$,$,${place},${panel},${str(mark)},${num(oh)},${num(ow)},.DOOR.,${sliding ? ".SLIDING_TO_LEFT." : overhead ? ".USERDEFINED." : s?.hand === "LH" ? ".SINGLE_SWING_LEFT." : ".SINGLE_SWING_RIGHT."},${overhead ? "'OVERHEAD'" : "$"})`,
          );
          props(fill, "Pset_DoorCommon", [
            ["Reference", ident(mark)],
            ["IsExternal", bool(w.exterior)],
            ...(s ? ([["Description", label(s.rooms)]] as [string, string][]) : []),
          ]);
        }
        f.add(`IFCRELFILLSELEMENT('${ifcGuid()}',$,$,$,${opening},${fill})`);
        contained.push(fill);
      }
    }

    // The ground floor's slab; under an upper floor, its floor structure.
    const out = outsideSize(plan);
    const slabT = k === 0 ? SLAB_M : FLOOR_DEPTH;
    const slabName = k === 0 ? "Floor slab" : `Floor structure, ${floorName(k).toLowerCase()}`;
    const slab = f.add(
      `IFCSLAB('${ifcGuid()}',$,${str(slabName)},$,$,${placeAt(storeyPlace)},${box(
        plan.width / 2,
        -plan.depth / 2,
        -slabT,
        out.w,
        out.d,
        slabT,
      )},$,.FLOOR.)`,
    );
    contained.push(slab);
    quantities(slab, "Qto_SlabBaseQuantities", [
      ["Width", "L", slabT],
      ["Perimeter", "L", 2 * (out.w + out.d)],
      ["GrossArea", "A", out.w * out.d],
      ["GrossVolume", "V", out.w * out.d * slabT],
    ]);
    f.add(
      `IFCRELCONTAINEDINSPATIALSTRUCTURE('${ifcGuid()}',$,$,$,(${contained.join(",")}),${storey})`,
    );

    // The roof, on the top storey: an IfcRoof made of one sloped slab per face, each face's
    // polygon extruded along its upward normal.
    if (k === top) {
      const sub = (a: P3, b: P3): P3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
      const dot = (a: P3, b: P3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
      const cross = (a: P3, b: P3): P3 => [
        a[1] * b[2] - a[2] * b[1],
        a[2] * b[0] - a[0] * b[2],
        a[0] * b[1] - a[1] * b[0],
      ];
      const unit = (a: P3): P3 => {
        const l = Math.hypot(...a);
        return [a[0] / l, a[1] / l, a[2] / l];
      };
      const dir3 = (a: P3) => f.add(`IFCDIRECTION((${num(a[0])},${num(a[1])},${num(a[2])}))`);
      const roofParts = [
        ...roofFaces(topPlan),
        ...dormerFaces(topPlan).flatMap((d) => d.roofs),
      ].map((face) => {
        // Plan-centred [x east, y up, z south] -> IFC storey frame (X east, Y north, Z up, from the
        // plan's north-west corner).
        let pts: P3[] = face.map(([x, y, z]) => [x + plan.width / 2, -(z + plan.depth / 2), y]);
        let n = unit(cross(sub(pts[1], pts[0]), sub(pts[2], pts[0])));
        if (n[2] < 0) {
          pts = [...pts].reverse();
          n = unit(cross(sub(pts[1], pts[0]), sub(pts[2], pts[0])));
        }
        const u = unit(sub(pts[1], pts[0]));
        const v = cross(n, u);
        const local = pts.map((q) => {
          const d = sub(q, pts[0]);
          return pt2(dot(d, u), dot(d, v));
        });
        const poly = f.add(`IFCPOLYLINE((${[...local, local[0]].join(",")}))`);
        const profile = f.add(`IFCARBITRARYCLOSEDPROFILEDEF(.AREA.,$,${poly})`);
        const pos = f.add(`IFCAXIS2PLACEMENT3D(${pt(...pts[0])},${dir3(n)},${dir3(u)})`);
        const solid = f.add(`IFCEXTRUDEDAREASOLID(${profile},${pos},${zAxis},${num(ROOF_T)})`);
        const rep = f.add(`IFCSHAPEREPRESENTATION(${body},'Body','SweptSolid',(${solid}))`);
        const shape = f.add(`IFCPRODUCTDEFINITIONSHAPE($,$,(${rep}))`);
        return f.add(
          `IFCSLAB('${ifcGuid()}',$,'Roof face',$,$,${placeAt(storeyPlace)},${shape},$,.ROOF.)`,
        );
      });
      const roofType = {
        gable: ".GABLE_ROOF.",
        hip: ".HIP_ROOF.",
        shed: ".SHED_ROOF.",
        flat: ".FLAT_ROOF.",
      }[plan.roof.type];
      const roof = f.add(
        `IFCROOF('${ifcGuid()}',$,'Roof',$,$,${placeAt(storeyPlace)},$,$,${roofType})`,
      );
      f.add(`IFCRELAGGREGATES('${ifcGuid()}',$,$,$,${roof},(${roofParts.join(",")}))`);
      f.add(`IFCRELCONTAINEDINSPATIALSTRUCTURE('${ifcGuid()}',$,$,$,(${roof}),${storey})`);
    }

    // A space per room, inside the wall faces, with its clear (net) floor area as a quantity.
    const spaces = lv.rooms.map((r) => {
      const c = clearRect(lv, r);
      const space = f.add(
        `IFCSPACE('${ifcGuid()}',$,${str(r.name)},${str(`${r.type}, ${(c.w * c.d).toFixed(1)} m2 net`)},$,${placeAt(storeyPlace)},${box(
          c.x + c.w / 2,
          -(c.y + c.d / 2),
          0,
          c.w,
          c.d,
          h,
        )},${str(r.name)},.ELEMENT.,.INTERNAL.,$)`,
      );
      props(space, "Pset_SpaceCommon", [
        ["Reference", ident(r.type)],
        ["IsExternal", bool(false)],
      ]);
      quantities(space, "Qto_SpaceBaseQuantities", [
        ["Height", "L", h],
        ["NetPerimeter", "L", 2 * (c.w + c.d)],
        ["GrossFloorArea", "A", roomArea(r)],
        ["NetFloorArea", "A", c.w * c.d],
        ["NetVolume", "V", c.w * c.d * h],
      ]);
      return space;
    });
    if (spaces.length)
      f.add(`IFCRELAGGREGATES('${ifcGuid()}',$,$,$,${storey},(${spaces.join(",")}))`);
  });

  return f.text(`${plan.name}.ifc`);
}
