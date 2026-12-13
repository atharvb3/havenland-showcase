import type { Block } from "../api/types";
import { fixtureKind, footprintOf } from "./fixtures";
import { DIM_CONVENTION, planDimChains } from "./dims";
import {
  floorName,
  grossFloorArea,
  levelPlans,
  storeyHeight,
  clearRect,
  deriveWalls,
  EXTERIOR_WALL,
  hingedAtEnd,
  netRoomArea,
  openingSpan,
  outsideSize,
  wallPieces,
  type BuildingPlan,
} from "./plan";
import { septicParts } from "./septic";
import { HOMESTEAD_LABEL, homesteadFootprint } from "./sizes";

/**
 * DXF export (AutoCAD R12 ASCII, which every CAD program reads) for handing a plan to an
 * architect or drafter: a building's floor plan, or the whole site plan. Units are metres,
 * north is +Y. Layers follow the AIA CAD layer names (A-WALL, A-DOOR, A-GLAZ, A-AREA for room
 * boundaries, A-AREA-IDEN, A-ANNO-DIMS; C-PROP for the property line, C-SITE for site
 * features). Walls and rooms are closed polylines (R12 POLYLINE, flag 1: R12 has no
 * LWPOLYLINE), so walls can be hatched and rooms area-queried; a room's boundary is its clear
 * inside face. Dimensions are DIMENSION entities, each with its anonymous block.
 *
 * Plan coordinates run x east, y south; DXF's Y runs north, so y is negated.
 */

const LAYERS: [string, number][] = [
  ["0", 7],
  ["A-WALL", 7],
  ["A-WALL-INTR", 8],
  ["A-DOOR", 4],
  ["A-GLAZ", 5],
  ["A-AREA", 2],
  ["A-AREA-IDEN", 2],
  ["A-ANNO-DIMS", 3],
  ["A-ANNO-TEXT", 7],
  ["A-FURN", 9],
  ["P-FIXT", 4],
  ["C-PROP", 1],
  ["C-SITE", 6],
];

type Pt = [number, number];

/** Builds the ENTITIES section (and dimension blocks); `toDxf()` wraps them in an R12 file. */
class Dxf {
  /** Group code / value pairs, flattened. */
  readonly out: string[] = [];
  /** Anonymous dimension blocks (*D1, *D2…), as group code / value pairs. */
  private blocks: string[] = [];
  private dims = 0;

  private pairs(...kv: (string | number)[]) {
    for (let i = 0; i < kv.length; i += 2) {
      const v = kv[i + 1];
      this.out.push(String(kv[i]), typeof v === "number" ? fixed(v) : v);
    }
  }

  line(layer: string, [x1, y1]: Pt, [x2, y2]: Pt) {
    this.pairs(0, "LINE", 8, layer, 10, x1, 20, y1, 30, 0, 11, x2, 21, y2, 31, 0);
  }

  /** A polyline (closed by default): R12 POLYLINE, its VERTEXes and SEQEND. */
  poly(layer: string, pts: Pt[], closed = true) {
    this.pairs(0, "POLYLINE", 8, layer, 66, 1, 10, 0, 20, 0, 30, 0, 70, closed ? 1 : 0);
    for (const [x, y] of pts) this.pairs(0, "VERTEX", 8, layer, 10, x, 20, y, 30, 0);
    this.pairs(0, "SEQEND", 8, layer);
  }

  arc(layer: string, [cx, cy]: Pt, r: number, startDeg: number, endDeg: number) {
    this.pairs(0, "ARC", 8, layer, 10, cx, 20, cy, 30, 0, 40, r, 50, startDeg, 51, endDeg);
  }

  circle(layer: string, [cx, cy]: Pt, r: number) {
    this.pairs(0, "CIRCLE", 8, layer, 10, cx, 20, cy, 30, 0, 40, r);
  }

  /** Text centred on the point (R12 alignment: 72 = 1 centre, 73 = 2 middle). */
  text(layer: string, [x, y]: Pt, height: number, value: string, rotDeg = 0) {
    this.pairs(0, "TEXT", 8, layer, 10, x, 20, y, 30, 0, 40, height, 1, ascii(value));
    if (rotDeg) this.pairs(50, rotDeg);
    this.pairs(72, 1, 73, 2, 11, x, 21, y, 31, 0);
  }

  /**
   * A linear dimension between p1 and p2, measured along x (horizontal) or y (vertical), its
   * line through `at` (the y of a horizontal one, the x of a vertical one). The anonymous block
   * holds what CAD shows until it regenerates the dimension: extension lines, the dimension
   * line with architectural ticks, and the measured length in metres.
   */
  dim(layer: string, p1: Pt, p2: Pt, dir: "h" | "v", at: number) {
    const name = `*D${++this.dims}`;
    const h = dir === "h";
    const d1: Pt = h ? [p1[0], at] : [at, p1[1]];
    const d2: Pt = h ? [p2[0], at] : [at, p2[1]];
    const len = Math.abs(h ? p2[0] - p1[0] : p2[1] - p1[1]);
    const mid: Pt = [(d1[0] + d2[0]) / 2, (d1[1] + d2[1]) / 2];
    // The text sits on the far side of the line from the measured points.
    const away = Math.sign(h ? at - p1[1] : at - p1[0]) || 1;
    const txt: Pt = h ? [mid[0], at + away * 0.14] : [at + away * 0.14, mid[1]];
    const b = new Dxf();
    const ext = 0.08 * away;
    b.line(layer, p1, h ? [d1[0], at + ext] : [at + ext, d1[1]]);
    b.line(layer, p2, h ? [d2[0], at + ext] : [at + ext, d2[1]]);
    b.line(layer, d1, d2);
    for (const [x, y] of [d1, d2]) b.line(layer, [x - 0.06, y - 0.06], [x + 0.06, y + 0.06]);
    b.text(layer, txt, 0.16, len.toFixed(2), h ? 0 : 90);
    this.blocks.push(
      "0", "BLOCK", "8", "0", "2", name, "70", "1", "10", "0", "20", "0", "30", "0", "3", name,
      ...b.out,
      "0", "ENDBLK", "8", "0",
    ); // prettier-ignore
    this.pairs(0, "DIMENSION", 8, layer, 2, name, 3, "STANDARD");
    this.pairs(10, d2[0], 20, d2[1], 30, 0, 11, txt[0], 21, txt[1], 31, 0, 70, 32, 1, "<>");
    this.pairs(13, p1[0], 23, p1[1], 33, 0, 14, p2[0], 24, p2[1], 34, 0, 50, h ? 0 : 90);
  }

  toDxf(): string {
    const head = [
      "0", "SECTION", "2", "HEADER",
      "9", "$ACADVER", "1", "AC1009",
      "9", "$INSUNITS", "70", "6",
      "9", "$DIMSTYLE", "2", "STANDARD",
      "0", "ENDSEC",
      "0", "SECTION", "2", "TABLES",
      "0", "TABLE", "2", "LTYPE", "70", "1",
      "0", "LTYPE", "2", "CONTINUOUS", "70", "0", "3", "Solid line", "72", "65", "73", "0", "40", "0.0",
      "0", "ENDTAB",
      "0", "TABLE", "2", "LAYER", "70", String(LAYERS.length),
      ...LAYERS.flatMap(([name, color]) => ["0", "LAYER", "2", name, "70", "0", "62", String(color), "6", "CONTINUOUS"]),
      "0", "ENDTAB",
      "0", "TABLE", "2", "STYLE", "70", "1",
      "0", "STYLE", "2", "STANDARD", "70", "0", "40", "0.0", "41", "1.0", "50", "0.0", "71", "0", "42", "0.2", "3", "txt", "4", "",
      "0", "ENDTAB",
      // Metric dimension style: 160 mm text, architectural ticks, metres to 2 decimals.
      "0", "TABLE", "2", "DIMSTYLE", "70", "1",
      "0", "DIMSTYLE", "2", "STANDARD", "70", "0", "3", "", "4", "", "5", "", "6", "", "7", "",
      "40", "1.0", "41", "0.12", "42", "0.0", "43", "0.4", "44", "0.08", "45", "0.01", "46", "0.0",
      "47", "0.0", "48", "0.0", "140", "0.16", "141", "0.09", "142", "0.06", "143", "3.28084",
      "144", "1.0", "145", "0.0", "146", "1.0", "147", "0.05",
      "71", "0", "72", "0", "73", "0", "74", "0", "75", "0", "76", "0", "77", "1", "78", "0",
      "170", "0", "171", "2", "172", "1", "173", "0", "174", "0", "175", "0", "176", "0", "177", "0", "178", "0",
      "0", "ENDTAB",
      "0", "ENDSEC",
      "0", "SECTION", "2", "BLOCKS",
      ...this.blocks,
      "0", "ENDSEC",
      "0", "SECTION", "2", "ENTITIES",
    ]; // prettier-ignore
    return [...head, ...this.out, "0", "ENDSEC", "0", "EOF", ""].join("\n");
  }
}

const fixed = (v: number) => (Math.abs(v) < 1e-9 ? "0" : String(Math.round(v * 1e4) / 1e4));
/** R12 text is plain ASCII: m² becomes m2, dashes and quotes are straightened. */
const ascii = (s: string) =>
  s
    .replace(/²/g, "2")
    .replace(/[–—]/g, "-")
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[^\x20-\x7e]/g, "?");

/** Plan (x east, y south) → DXF (X east, Y north), shifted by an origin. */
const P = (x: number, y: number, ox = 0, oy = 0): Pt => [ox + x, oy - y];

const deg = (dx: number, dy: number) => ((Math.atan2(dy, dx) * 180) / Math.PI + 360) % 360;

function drawPlan(d: Dxf, plan: BuildingPlan, ox = 0, oy = 0) {
  const p = (x: number, y: number) => P(x, y, ox, oy);
  for (const w of deriveWalls(plan)) {
    const t = w.thickness / 2;
    for (const [a, b] of wallPieces(w)) {
      const [x0, y0, x1, y1] =
        w.orient === "h" ? [a, w.at - t, b, w.at + t] : [w.at - t, a, w.at + t, b];
      d.poly(w.exterior ? "A-WALL" : "A-WALL-INTR", [p(x0, y0), p(x1, y0), p(x1, y1), p(x0, y1)]);
    }
  }
  for (const o of plan.openings) {
    const span = openingSpan(plan, o);
    if (!span) continue;
    const len = span.to - span.from;
    const h = span.orient === "h";
    if (o.type === "door") {
      // Hinged at the opening's start (or end, if the plan says so), swinging into its own room.
      const into = o.side === "n" || o.side === "w" ? 1 : -1;
      const [hingeAt, jambAt] = hingedAtEnd(o) ? [span.to, span.from] : [span.from, span.to];
      const hinge: Pt = h ? [hingeAt, span.at] : [span.at, hingeAt];
      const leaf: Pt = h ? [hingeAt, span.at + into * len] : [span.at + into * len, hingeAt];
      const jamb: Pt = h ? [jambAt, span.at] : [span.at, jambAt];
      const [hx, hy] = p(...hinge);
      const [lx, ly] = p(...leaf);
      const [jx, jy] = p(...jamb);
      d.line("A-DOOR", [hx, hy], [lx, ly]);
      const a1 = deg(lx - hx, ly - hy);
      const a2 = deg(jx - hx, jy - hy);
      // DXF arcs run counter-clockwise from start to end: pick the quarter between them.
      const ccw = (a2 - a1 + 360) % 360;
      d.arc("A-DOOR", [hx, hy], len, ccw <= 180 ? a1 : a2, ccw <= 180 ? a2 : a1);
    } else {
      // Glazing (or a garage door's panel): two lines within the wall's thickness, and the jambs.
      const half = o.type === "window" ? 0.07 : 0.05;
      for (const off of [-half, half]) {
        d.line(
          "A-GLAZ",
          p(...((h ? [span.from, span.at + off] : [span.at + off, span.from]) as Pt)),
          p(...((h ? [span.to, span.at + off] : [span.at + off, span.to]) as Pt)),
        );
      }
      for (const at of [span.from, span.to]) {
        d.line(
          "A-GLAZ",
          p(...((h ? [at, span.at - half] : [span.at - half, at]) as Pt)),
          p(...((h ? [at, span.at + half] : [span.at + half, at]) as Pt)),
        );
      }
    }
  }
  for (const r of plan.rooms) {
    // The room's boundary at the inside face of its walls: its area is the clear (net) area.
    const cr = clearRect(plan, r);
    d.poly("A-AREA", [
      p(cr.x, cr.y),
      p(cr.x + cr.w, cr.y),
      p(cr.x + cr.w, cr.y + cr.d),
      p(cr.x, cr.y + cr.d),
    ]);
    const c = p(r.x + r.w / 2, r.y + r.d / 2);
    const size = Math.min(0.25, r.w / 10, r.d / 6);
    d.text("A-AREA-IDEN", [c[0], c[1] + size * 1.1], size, r.name);
    d.text(
      "A-AREA-IDEN",
      [c[0], c[1] - size * 0.3],
      size * 0.7,
      `${cr.w.toFixed(2)} x ${cr.d.toFixed(2)} clear`,
    );
    d.text(
      "A-AREA-IDEN",
      [c[0], c[1] - size * 1.3],
      size * 0.7,
      `${netRoomArea(plan, r).toFixed(1)} m2 net`,
    );
  }
}

/**
 * Dimension strings outside the footprint (building/dims.ts): door and window centrelines on
 * each side, interior wall lines and the overall size to the outside faces on the south and
 * east.
 */
function drawDims(d: Dxf, plan: BuildingPlan) {
  const t = EXTERIOR_WALL / 2;
  for (const c of planDimChains(plan)) {
    const off = t + 0.6 + 0.5 * c.level;
    // Plan y grows south: the north side's line is above (smaller y), the south's below.
    for (let i = 0; i + 1 < c.stops.length; i++) {
      const [a, b] = [c.stops[i], c.stops[i + 1]];
      if (c.side === "n" || c.side === "s") {
        const wallY = c.side === "n" ? -t : plan.depth + t;
        const lineY = c.side === "n" ? -off : plan.depth + off;
        d.dim("A-ANNO-DIMS", P(a, wallY), P(b, wallY), "h", P(0, lineY)[1]);
      } else {
        const wallX = c.side === "w" ? -t : plan.width + t;
        const lineX = c.side === "w" ? -off : plan.width + off;
        d.dim("A-ANNO-DIMS", P(wallX, a), P(wallX, b), "v", lineX);
      }
    }
  }
}

/** One building's floor plan, its north-west corner (wall centrelines) at the origin. */
const PLUMBING = new Set([
  "toilet-procedural",
  "vanity-procedural",
  "shower-procedural",
  "tub-procedural",
  "kitchen_run",
]);

export function planToDxf(plan: BuildingPlan): string {
  const d = new Dxf();
  // Upper floors side by side to the east of the ground floor, each titled under it.
  const levels = levelPlans(plan);
  const gap = plan.width + 6;
  levels.forEach((lv, k) => {
    drawPlan(d, lv, k * gap, 0);
    // Furniture and plumbing fixtures placed by hand (AIA A-FURN, P-FIXT).
    for (const f of lv.furniture ?? []) {
      const r = footprintOf(f);
      const layer = PLUMBING.has(f.kind) ? "P-FIXT" : "A-FURN";
      const x0 = k * gap + r.x0;
      const x1 = k * gap + r.x1;
      d.poly(layer, [
        [x0, -r.y0],
        [x1, -r.y0],
        [x1, -r.y1],
        [x0, -r.y1],
      ]);
      d.text(layer, [k * gap + f.x, -f.y], 0.1, fixtureKind(f.kind).short);
    }
    if (levels.length > 1)
      d.text("A-ANNO-TEXT", [k * gap + plan.width / 2, -plan.depth - 1.4], 0.3, floorName(k));
  });
  drawDims(d, levels[0]);
  const out = outsideSize(plan);
  const storeyNote =
    levels.length > 1
      ? ` ${levels.length} storeys, ${grossFloorArea(plan).toFixed(1)} m2 gross in all; floors ${storeyHeight(plan).toFixed(2)} m apart.`
      : "";
  d.text("A-ANNO-TEXT", [plan.width / 2, 2.6], 0.35, plan.name);
  d.text(
    "A-ANNO-TEXT",
    [plan.width / 2, 2.15],
    0.16,
    `Floor plan${levels.length > 1 ? "s" : ""}, metres, north up. ${out.w.toFixed(2)} x ${out.d.toFixed(2)} m outside, ${(out.w * out.d).toFixed(1)} m2 gross${levels.length > 1 ? " a floor" : ""}. Walls ${plan.wall_height} m high.${storeyNote}`,
  );
  d.text("A-ANNO-TEXT", [plan.width / 2, 1.85], 0.13, DIM_CONVENTION);
  d.text(
    "A-ANNO-TEXT",
    [plan.width / 2, 1.6],
    0.13,
    "Prepared with Havenland - concept plan, not for construction.",
  );
  return d.toDxf();
}

/**
 * The site plan: every building's floor plan turned and placed where it stands (metres east
 * and north of the site point), wells, septic tanks and fields, tanks and solar rows, and the
 * parcel boundary.
 */
export function siteToDxf(blocks: Block[], boundary: Pt[] | null, title: string): string {
  const d = new Dxf();
  // Land frame (x east, z south) → DXF (X east, Y north).
  const L = (x: number, z: number): Pt => [x, -z];
  const turned = (b: Block, lx: number, lz: number): Pt => {
    // A block's local (x, z) turned by its rotation about y, as three.js does.
    const c = Math.cos(b.rotation_y);
    const s = Math.sin(b.rotation_y);
    return L(b.position[0] + lx * c + lz * s, b.position[2] - lx * s + lz * c);
  };
  if (boundary)
    d.poly(
      "C-PROP",
      boundary.map(([x, z]) => L(x, z)),
    );

  for (const b of blocks) {
    if (b.plan) {
      // Plan coordinates are relative to the footprint's north-west corner; blocks to its centre.
      const sub = new Dxf();
      drawPlan(sub, b.plan);
      const cx = b.plan.width / 2;
      const cy = b.plan.depth / 2;
      for (const e of transformEntities(sub, (x, y) => turned(b, x - cx, -y - cy)))
        d.out.push(...e);
      const out = outsideSize(b.plan);
      d.text("A-ANNO-TEXT", turned(b, 0, b.plan.depth / 2 + 1.2), 0.6, b.plan.name);
      d.text(
        "A-ANNO-TEXT",
        turned(b, 0, b.plan.depth / 2 + 2),
        0.4,
        `${out.w.toFixed(2)} x ${out.d.toFixed(2)} m outside`,
      );
      continue;
    }
    const [x, y] = turned(b, 0, 0);
    if (b.type === "well") {
      d.circle("C-SITE", [x, y], 0.5);
      d.text("C-SITE", [x, y - 1], 0.4, "Well");
    } else if (b.type === "septic") {
      const parts = septicParts(b.position[0], b.position[2], b.rotation_y);
      for (const [part, label] of [
        [parts.tank, "Septic tank"],
        [parts.field, "Drain field"],
      ] as const) {
        const c = Math.cos(part.rotY);
        const s = Math.sin(part.rotY);
        const corner = (u: number, v: number) => L(part.x + u * c + v * s, part.z - u * s + v * c);
        d.poly("C-SITE", [
          corner(-part.halfW, -part.halfD),
          corner(part.halfW, -part.halfD),
          corner(part.halfW, part.halfD),
          corner(-part.halfW, part.halfD),
        ]);
        d.text("C-SITE", L(part.x, part.z), 0.4, label);
      }
    } else if (b.type === "tank") {
      d.circle("C-SITE", [x, y], 1.5);
      d.text("C-SITE", [x, y], 0.35, "Water tank");
    } else if (b.type === "solar_row") {
      d.poly("C-SITE", [
        turned(b, -5.5, -1),
        turned(b, 5.5, -1),
        turned(b, 5.5, 1),
        turned(b, -5.5, 1),
      ]);
      d.text("C-SITE", [x, y], 0.35, `Solar ${b.kw ?? "?"} kW`);
    } else if (homesteadFootprint(b.type)) {
      const { halfW: w, halfD: h } = homesteadFootprint(b.type)!;
      d.poly("C-SITE", [turned(b, -w, -h), turned(b, w, -h), turned(b, w, h), turned(b, -w, h)]);
      d.text("C-SITE", [x, y], 0.4, HOMESTEAD_LABEL[b.type] ?? b.type);
    } else {
      d.circle("C-SITE", [x, y], 0.5);
      d.text("C-SITE", [x, y - 1], 0.4, b.type);
    }
  }
  // North arrow off the drawing's top-left corner, and the title under the drawing.
  const [minX, minY, maxX, maxY] = extents(d);
  // Annotation scaled to the drawing, so it reads on a large parcel too.
  const k = Math.max(1, (maxX - minX) / 120);
  const ax = minX - 8 * k;
  const ay = maxY - 6 * k;
  d.line("A-ANNO-TEXT", [ax, ay - 3 * k], [ax, ay + 3 * k]);
  d.line("A-ANNO-TEXT", [ax, ay + 3 * k], [ax - 0.8 * k, ay + 1.6 * k]);
  d.line("A-ANNO-TEXT", [ax, ay + 3 * k], [ax + 0.8 * k, ay + 1.6 * k]);
  d.text("A-ANNO-TEXT", [ax, ay + 4 * k], 0.8 * k, "N");
  d.text(
    "A-ANNO-TEXT",
    [(minX + maxX) / 2, minY - 6 * k],
    1.2 * k,
    `${title}: site plan, metres from the site point, north up. Havenland concept plan - not a survey.`,
  );
  return d.toDxf();
}

/** The drawing's extents [minX, minY, maxX, maxY] over every entity's points. */
function extents(d: Dxf): [number, number, number, number] {
  const xs: number[] = [];
  const ys: number[] = [];
  let type = "";
  for (let i = 0; i < d.out.length; i += 2) {
    if (d.out[i] === "0") type = d.out[i + 1];
    if (type === "POLYLINE") continue; // its point is a placeholder; the vertices count
    if (d.out[i] === "10" || d.out[i] === "11") xs.push(Number(d.out[i + 1]));
    if (d.out[i] === "20" || d.out[i] === "21") ys.push(Number(d.out[i + 1]));
  }
  if (!xs.length) return [0, 0, 0, 0];
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}

/**
 * Re-emit another writer's entities with each point moved: coordinates come in (10,20) and
 * (11,21) pairs; ARC angles turn with the transform's rotation.
 */
function transformEntities(src: Dxf, f: (x: number, y: number) => Pt): string[][] {
  const out = src.out;
  const ents: string[][] = [];
  let cur: string[] = [];
  for (let i = 0; i < out.length; i += 2) {
    if (out[i] === "0" && cur.length) {
      ents.push(cur);
      cur = [];
    }
    cur.push(out[i], out[i + 1]);
  }
  if (cur.length) ents.push(cur);
  const [ox, oy] = f(0, 0);
  const [ex, ey] = f(1, 0);
  const turn = deg(ex - ox, ey - oy);
  return ents.map((e) => {
    const get = (code: string) => {
      const i = e.findIndex((v, k) => k % 2 === 0 && v === code);
      return i >= 0 ? Number(e[i + 1]) : null;
    };
    const res = [...e];
    for (const [cx, cy] of [
      ["10", "20"],
      ["11", "21"],
    ]) {
      const x = get(cx);
      const y = get(cy);
      if (x == null || y == null) continue;
      const [nx, ny] = f(x, y);
      res[res.findIndex((v, k) => k % 2 === 0 && v === cx) + 1] = fixed(nx);
      res[res.findIndex((v, k) => k % 2 === 0 && v === cy) + 1] = fixed(ny);
    }
    for (const code of ["50", "51"]) {
      const a = get(code);
      if (a == null) continue;
      res[res.findIndex((v, k) => k % 2 === 0 && v === code) + 1] = fixed((a + turn) % 360);
    }
    return res;
  });
}
