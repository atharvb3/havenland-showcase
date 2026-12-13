import {
  deriveWalls,
  eaveHeight,
  EXTERIOR_WALL,
  FLOOR_DEPTH,
  floorName,
  levelElevation,
  levelPlans,
  type BuildingPlan,
} from "./plan";
import { dormerFaces, gableInfill, roofFaces, type P3 } from "./roof";

/**
 * Exterior elevations and a roof plan of a building plan, as 2D drawing primitives in metres,
 * from the same roof and wall geometry the 3D model and the IFC export use (building/roof.ts,
 * building/plan.ts). The permit packet draws them (pages/PacketPage.tsx).
 *
 * An elevation looks straight at one outside wall: u runs left to right as seen, y is height
 * above the floor (grade at 0). What hides what: the roof behind the wall's outside face is
 * drawn first, then the wall with its gable infill and openings, then the roof in front of it
 * (the eaves' overhang, which covers the wall top). Roof faces are cut at the wall's plane; the
 * cut isn't stroked, so a face reads as one piece.
 */

export type View = "south" | "north" | "east" | "west";
type Pt = [number, number];

export interface Shape {
  kind: "roof" | "wall" | "window" | "door" | "glass_door" | "garage_door";
  /** The filled outline. */
  pts: Pt[];
  /** The lines to stroke (a roof piece's cut and a wall's top aren't). */
  edges: [Pt, Pt][];
}

export interface Elevation {
  view: View;
  /** In draw order. */
  shapes: Shape[];
  /** Extent: u from min to max, y from 0 to top. */
  uMin: number;
  uMax: number;
  top: number;
  /** Heights worth a level mark: the top of the wall, and the ridge (or high edge). */
  wallHeight: number;
  ridge: number;
}

/** Looking at each wall from outside: the way the viewer faces, and their right hand. */
const VIEWS: Record<View, { wall: "ext-n" | "ext-s" | "ext-e" | "ext-w"; f: P3; right: P3 }> = {
  south: { wall: "ext-s", f: [0, 0, -1], right: [1, 0, 0] },
  north: { wall: "ext-n", f: [0, 0, 1], right: [-1, 0, 0] },
  east: { wall: "ext-e", f: [-1, 0, 0], right: [0, 0, -1] },
  west: { wall: "ext-w", f: [1, 0, 0], right: [0, 0, 1] },
};

const dot = (a: P3, b: P3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const EPS = 1e-9;

/**
 * The part of a convex face on one side of the plane depth = d0 (near: depth <= d0), with a
 * flag per edge (i to i+1) for edges along the cut, which aren't drawn.
 */
export function clipFace(
  face: P3[],
  f: P3,
  d0: number,
  near: boolean,
): { pts: P3[]; cut: boolean[] } {
  const side = (p: P3) => (near ? d0 - dot(p, f) : dot(p, f) - d0); // >= 0 is kept
  const pts: P3[] = [];
  const made: boolean[] = [];
  for (let i = 0; i < face.length; i++) {
    const a = face[i];
    const b = face[(i + 1) % face.length];
    const sa = side(a);
    const sb = side(b);
    if (sa >= -EPS) {
      pts.push(a);
      made.push(false);
    }
    if ((sa > EPS && sb < -EPS) || (sa < -EPS && sb > EPS)) {
      const t = sa / (sa - sb);
      pts.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]);
      made.push(true);
    }
  }
  return { pts, cut: pts.map((_, i) => made[i] && made[(i + 1) % pts.length]) };
}

export function elevation(plan: BuildingPlan, view: View): Elevation {
  const { wall: wallId, f, right } = VIEWS[view];
  const t = EXTERIOR_WALL / 2;
  const H = eaveHeight(plan); // the top floor's plate
  const W = plan.width;
  const D = plan.depth;
  // Plan [x east, y south] → the 3D frame centred on the footprint.
  const at = (px: number, py: number, h: number): P3 => [px - W / 2, h, py - D / 2];
  const project = (p: P3): Pt => [dot(p, right), p[1]];
  const horizontal = wallId === "ext-n" || wallId === "ext-s";
  const len = horizontal ? W : D;
  // A point `along` the wall (plan x on n/s, plan y on e/w) at height h, on its outside face.
  const onWall = (along: number, h: number): Pt => {
    const p =
      wallId === "ext-s"
        ? at(along, D + t, h)
        : wallId === "ext-n"
          ? at(along, -t, h)
          : wallId === "ext-e"
            ? at(W + t, along, h)
            : at(-t, along, h);
    return project(p);
  };
  // The wall's outside face is the cut: depth of a point on it.
  const d0 = dot(horizontal ? at(0, wallId === "ext-s" ? D + t : -t, 0) : at(wallId === "ext-e" ? W + t : -t, 0, 0), f);

  const faces = roofFaces(plan);
  const pieces = (near: boolean): Shape[] =>
    faces
      .map((face) => clipFace(face, f, d0, near))
      .filter((c) => c.pts.length >= 2)
      .map((c) => ({ c, depth: c.pts.reduce((s, p) => s + dot(p, f), 0) / c.pts.length }))
      .sort((a, b) => b.depth - a.depth)
      .map(({ c }) => {
        const pts = c.pts.map(project);
        const edges = pts.flatMap((p, i): [Pt, Pt][] => (c.cut[i] ? [] : [[p, pts[(i + 1) % pts.length]]]));
        return { kind: "roof" as const, pts, edges };
      });

  // The wall: corner to corner on its outside face, carried up by any gable or shed infill.
  const infill = gableInfill(plan).find((g) => g.wall === wallId);
  const top: Pt[] = infill ? infill.chain.map(([a, h]) => onWall(a, h)) : [onWall(-t, H), onWall(len + t, H)];
  const base: Pt[] = [onWall(len + t, 0), onWall(-t, 0)];
  const wallPts = [...base, ...top];
  // Stroke the ends and the grade, not the top: the roof covers it (or draws it).
  const wallEdges: [Pt, Pt][] = [
    [base[1], base[0]],
    [base[0], top[top.length - 1]],
    [top[0], base[1]],
    // A shed's high wall rises straight up at its corners; those edges show.
    ...top.slice(1).flatMap((p, i): [Pt, Pt][] => (Math.abs(p[0] - top[i][0]) < 1e-9 ? [[top[i], p]] : [])),
  ];
  const wall: Shape = { kind: "wall", pts: wallPts, edges: wallEdges };

  // Every storey's doors and windows in this wall, each at its floor's level.
  const openings: Shape[] = levelPlans(plan).flatMap((lv, k) => {
    const ext = deriveWalls(lv).find((w) => w.id === wallId)!;
    const y = levelElevation(plan, k);
    return ext.openings.map((o) => {
      const a = ext.from + o.start;
      const b = ext.from + o.end;
      const [s, h] = [o.sill + y, o.head + y];
      const pts: Pt[] = [onWall(a, s), onWall(b, s), onWall(b, h), onWall(a, h)];
      const edges = pts.map((p, i): [Pt, Pt] => [p, pts[(i + 1) % 4]]);
      // A meeting rail on windows and sliding doors; a garage door's sections.
      if (o.type === "garage_door")
        for (const f of [0.25, 0.5, 0.75]) edges.push([onWall(a, s + (h - s) * f), onWall(b, s + (h - s) * f)]);
      else if (o.type !== "door") edges.push([onWall((a + b) / 2, s), onWall((a + b) / 2, h)]);
      return { kind: o.type, pts, edges };
    });
  });

  // Dormers: facing the viewer, over the wall (their fronts stand on it); side on, behind the
  // gable wall, which hides all but what pokes past the roof line; on the far slope, hidden.
  const facing: Shape[] = [];
  const sideOn: Shape[] = [];
  for (const d of dormerFaces(plan)) {
    const front = d.walls[0];
    const n = normalOf(front);
    const toward = -dot(n, f);
    const flat = (face: P3[], kind: Shape["kind"]): Shape => {
      const pts = face.map(project);
      return { kind, pts, edges: pts.map((p, i): [Pt, Pt] => [p, pts[(i + 1) % pts.length]]) };
    };
    const parts = [...d.roofs.map((r) => ({ r, kind: "roof" as const })), ...d.walls.map((r) => ({ r, kind: "wall" as const }))]
      .sort((a, b) => dot(centroid(b.r), f) - dot(centroid(a.r), f))
      .map(({ r, kind }) => flat(r, kind));
    if (toward > 0.5) facing.push(...parts, flat(d.window, "window"));
    else if (Math.abs(toward) <= 0.5) sideOn.push(...parts);
  }

  const shapes = [...pieces(false), ...sideOn, wall, ...openings, ...facing, ...pieces(true)];
  const us = shapes.flatMap((s) => s.pts.map((p) => p[0]));
  const ys = shapes.flatMap((s) => s.pts.map((p) => p[1]));
  return {
    view,
    shapes,
    uMin: Math.min(...us),
    uMax: Math.max(...us),
    top: Math.max(...ys),
    wallHeight: H,
    ridge: Math.max(...faces.flatMap((fc) => fc.map((p) => p[1]))),
  };
} // prettier-ignore

function normalOf(face: P3[]): P3 {
  const [a, b, c] = face;
  const u: P3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const v: P3 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
  const n: P3 = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
  const l = Math.hypot(...n) || 1;
  return [n[0] / l, n[1] / l, n[2] / l];
}
const centroid = (face: P3[]): P3 =>
  [0, 1, 2].map((i) => face.reduce((s, p) => s + p[i], 0) / face.length) as P3;

/** How thick the roof is drawn where a section cuts it (rafters and roofing). */
export const ROOF_T = 0.25;
const SLAB_T = 0.15;

export interface Section {
  /** Where it cuts: across the ridge, through the plan's middle. */
  cut: { axis: "x" | "y"; at: number };
  /** Seen looking this way. */
  looking: "west" | "north";
  /** The cut walls (split around any opening the cut passes through), roof and slab. */
  shapes: { kind: "wall" | "roof" | "slab"; pts: Pt[] }[];
  /** The ceiling's line, inside the outside walls. */
  ceiling: [Pt, Pt];
  /** Rooms the cut passes through: their span along the section, name and floor level. */
  rooms: { name: string; u0: number; u1: number; y: number }[];
  /** Each floor's finished level, and its name (one entry for a single storey). */
  levels: { y: number; name: string }[];
  uMin: number;
  uMax: number;
  top: number;
  wallHeight: number;
}

/**
 * A building section across the ridge through the middle of the plan, looking west (ridge
 * along x) or north (ridge along y): the walls the cut passes through, the roof cut as a band
 * on its line, the slab and the ceiling, with the rooms named.
 */
export function section(plan: BuildingPlan): Section {
  const t = EXTERIOR_WALL / 2;
  const H = plan.wall_height;
  const top = eaveHeight(plan);
  const W = plan.width;
  const D = plan.depth;
  const alongX = plan.roof.ridge === "x";
  // Cut x = W/2 seen looking west (south on the left), or y = D/2 looking north (west left).
  const cut = alongX ? { axis: "x" as const, at: W / 2 } : { axis: "y" as const, at: D / 2 };
  // Plan position across the cut → u, growing to the viewer's right (north, or east).
  const u = (p: number) => (alongX ? D - p : p);
  const len = alongX ? D : W;
  const shapes: Section["shapes"] = [];
  const box = (a: number, b: number, y0: number, y1: number): Pt[] => {
    const [u0, u1] = [u(a), u(b)].sort((m, n) => m - n);
    return [[u0, y0], [u1, y0], [u1, y1], [u0, y1]];
  };
  shapes.push({ kind: "slab", pts: box(-t, len + t, -SLAB_T, 0) });
  const levels = levelPlans(plan);
  levels.forEach((lv, k) => {
    const y = levelElevation(plan, k);
    // An upper floor's structure, and the outside walls carried across it.
    if (k > 0) shapes.push({ kind: "slab", pts: box(-t, len + t, y - FLOOR_DEPTH, y) });
    for (const w of deriveWalls(lv)) {
      // Walls across the cut: east-west walls for a cut at x, north-south ones for a cut at y.
      if ((w.orient === "h") !== alongX) continue;
      if (cut.at < w.solidFrom - 1e-9 || cut.at > w.solidTo + 1e-9) continue;
      const half = w.thickness / 2;
      const through = w.openings.find((o) => cut.at > w.from + o.start && cut.at < w.from + o.end);
      const spans: [number, number][] = through ? [[0, through.sill], [through.head, H]] : [[0, H]];
      for (const [y0, y1] of spans) if (y1 - y0 > 1e-9) shapes.push({ kind: "wall", pts: box(w.at - half, w.at + half, y + y0, y + y1) });
    }
  });
  // The roof where the plane meets each face: a line, drawn as a band ROOF_T thick above it.
  const c = cut.at - (alongX ? W / 2 : D / 2); // the cut in the centred 3D frame
  const toU = (p: P3) => u(alongX ? p[2] + D / 2 : p[0] + W / 2);
  for (const face of roofFaces(plan)) {
    const hits: Pt[] = [];
    for (let i = 0; i < face.length; i++) {
      const a = face[i];
      const b = face[(i + 1) % face.length];
      const da = (alongX ? a[0] : a[2]) - c;
      const db = (alongX ? b[0] : b[2]) - c;
      if (Math.abs(da) < 1e-9) hits.push([toU(a), a[1]]);
      else if (da * db < 0) {
        const k = da / (da - db);
        const p: P3 = [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
        hits.push([toU(p), p[1]]);
      }
    }
    if (hits.length < 2) continue;
    hits.sort((m, n) => m[0] - n[0]);
    const [p, q] = [hits[0], hits[hits.length - 1]];
    if (Math.abs(q[0] - p[0]) < 1e-9) continue;
    shapes.push({ kind: "roof", pts: [p, q, [q[0], q[1] + ROOF_T], [p[0], p[1] + ROOF_T]] });
  }
  const rooms = levels.flatMap((lv, k) =>
    lv.rooms
      .filter((r) => (alongX ? r.x < cut.at && cut.at < r.x + r.w : r.y < cut.at && cut.at < r.y + r.d))
      .map((r) => {
        const [a, b] = alongX ? [r.y, r.y + r.d] : [r.x, r.x + r.w];
        const [u0, u1] = [u(a), u(b)].sort((m, n) => m - n);
        return { name: r.name, u0, u1, y: levelElevation(plan, k) };
      })
      .sort((m, n) => m.u0 - n.u0),
  );
  const us = shapes.flatMap((s) => s.pts.map((p) => p[0]));
  const ys = shapes.flatMap((s) => s.pts.map((p) => p[1]));
  const inner = [u(t), u(len - t)].sort((m, n) => m - n);
  return {
    cut,
    looking: alongX ? "west" : "north",
    shapes,
    ceiling: [[inner[0], top], [inner[1], top]],
    rooms,
    levels: levels.map((_, k) => ({ y: levelElevation(plan, k), name: floorName(k) })),
    uMin: Math.min(...us),
    uMax: Math.max(...us),
    top: Math.max(...ys),
    wallHeight: H,
  };
} // prettier-ignore

/**
 * The roof seen from above, north up: each face's outline (eaves, ridges, hips, valleys) in
 * metres east and south of the footprint's centre, and the walls' outside face beneath it.
 */
export function roofPlan(plan: BuildingPlan): { faces: Pt[][]; walls: Pt[] } {
  const t = EXTERIOR_WALL / 2;
  const hw = plan.width / 2 + t;
  const hd = plan.depth / 2 + t;
  return {
    faces: roofFaces(plan).map((face) => face.map(([x, , z]): Pt => [x, z])),
    walls: [
      [-hw, -hd],
      [hw, -hd],
      [hw, hd],
      [-hw, hd],
    ],
  };
}
