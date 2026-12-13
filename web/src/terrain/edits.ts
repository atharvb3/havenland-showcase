/**
 * Land edits on the real land: level a pad, dig a pond or a hole, raise a berm, clear the mapped
 * trees from an area, grade a driveway, lay a surface (lawn, beds, gravel, paving), put up a
 * fence. Each edit is exact geometry over the measured elevation (no generated detail): a shape
 * on the ground, a target level or depth, and side slopes that run out to meet the existing
 * ground, as an earthworks drawing would show them.
 *
 * Heights are in the land frame (metres, y up, 0 = the ground at the site point), like
 * LandLayer.heightAt. Edits apply in order, each to the ground the earlier ones left.
 */

export type ShapeKind = "rect" | "ellipse" | "path";

/** A rectangle or ellipse on the ground: centre, full width (east-west before turning), full
 * depth, and turn in radians about y (as blocks turn). Or a path (a driveway, a fence line):
 * its centreline through `points`, `w` wide. */
export interface LandShape {
  kind: ShapeKind;
  x: number;
  z: number;
  w: number;
  d: number;
  rot: number;
  /** A path's centreline, in the shape's own axes: metres from (x, z) before turning. */
  points?: [number, number][];
}

interface EditBase {
  id: string;
  /** What the person or the AI called it ("House pad", "Pond"). */
  name?: string | null;
  shape: LandShape;
  /** What covers the ground it disturbs once the work is done (erosion control). */
  cover?: GroundCover | null;
  /** Which phase of the project it's done in (1 first); none means the first. */
  phase?: number | null;
}

/** Disturbed ground, once the work is done: left bare, seeded, or mulched (straw, wood chips). */
export type GroundCover = "seed" | "mulch";

/** A rectangle's sides, in its own axes (north is -v before it's turned). */
export type PadSide = "n" | "s" | "e" | "w";

/** A flat pad at height y, with cut and fill slopes of `batter` metres across per metre up. */
export interface LevelEdit extends EditBase {
  type: "level";
  y: number;
  batter: number;
  /** Sides held up (or back) by a retaining wall instead of a slope (rectangles only). */
  walls?: PadSide[];
}

/** A swale or ditch along a path: a channel `depth` below the ground, the path's width across
 * its bottom, sides of `side` m across per m down. Its bottom follows the ground's fall. */
export interface SwaleEdit extends EditBase {
  type: "swale";
  depth: number;
  side: number;
}

/** A pond or hole: a flat bottom at bottom_y, sides of `side` m across per m down, and an
 * optional water level (ponds). */
export interface DigEdit extends EditBase {
  type: "dig";
  bottom_y: number;
  side: number;
  water_y: number | null;
}

/** A berm or mound: the ground raised by `height`, sides of `side` m across per m up. */
export interface RaiseEdit extends EditBase {
  type: "raise";
  height: number;
  side: number;
}

/** Take the mapped trees out of an area (the ground stays as it is). */
export interface ClearEdit extends EditBase {
  type: "clear";
}

/** A deck: a level platform with its surface at `y`, on posts over the ground as it is. */
export interface DeckEdit extends EditBase {
  type: "deck";
  y: number;
}

/** Thin the mapped trees in an area so their crowns stand `gap_m` apart (fire safety). */
export interface ThinEdit extends EditBase {
  type: "thin";
  gap_m: number;
}

export type TreeKind = "fruit" | "shade" | "conifer";

/** Plant trees: a row (a narrow shape) or rows across the shape, `spacing` apart, drawn at a
 * chosen mature height. */
export interface PlantEdit extends EditBase {
  type: "plant";
  kind: TreeKind;
  spacing: number;
  height: number;
}

export type DriveSurface = "gravel" | "paved" | "dirt";

/**
 * A driveway or track graded along a path: its surface follows the ground, smoothed, held to
 * `max_grade` (rise over run) from its start, level across its width, with cut and fill side
 * slopes of `batter` run per rise. `depth` is the surfacing laid on the graded ground.
 */
export interface DriveEdit extends EditBase {
  type: "drive";
  max_grade: number;
  batter: number;
  surface: DriveSurface;
  depth: number;
  /** A shared road serving the lots of a split: lot edges along it count as road frontage. */
  serves_lots?: boolean;
}

export type SurfaceKind = "lawn" | "garden" | "gravel" | "paving" | "mulch";

/** A surface laid on the ground as it is: lawn, garden beds, gravel, paving, mulch; `depth`
 * of material (topsoil, bed mix, stone, base and pavers, mulch). */
export interface SurfaceEdit extends EditBase {
  type: "surface";
  material: SurfaceKind;
  depth: number;
}

export type FenceKind = "wire" | "rail" | "board" | "deer";

/** A fence along a path: posts every `post_spacing` metres, `height` tall. */
export interface FenceEdit extends EditBase {
  type: "fence";
  kind: FenceKind;
  height: number;
  post_spacing: number;
}

/** A line splitting the parcel into lots (parcel/lots.ts); it doesn't touch the ground. */
export interface LotLineEdit extends EditBase {
  type: "lot_line";
}

/** An easement: a strip of land (a path shape, its width) for access or a utility line,
 * often across someone else's parcel. It doesn't touch the ground. */
export interface EasementEdit extends EditBase {
  type: "easement";
  purpose: "access" | "utility";
}

/** A note pinned on the land ("big oak, keep"); it doesn't touch the ground. */
export interface NoteEdit extends EditBase {
  type: "note";
  text: string;
  /** A photo of the spot, kept with the site (its served path). */
  photo?: string | null;
}

export type LandEdit =
  | DeckEdit
  | ThinEdit
  | EasementEdit
  | SwaleEdit
  | NoteEdit
  | LotLineEdit
  | LevelEdit
  | DigEdit
  | RaiseEdit
  | ClearEdit
  | PlantEdit
  | DriveEdit
  | SurfaceEdit
  | FenceEdit;
export type LandEditType = LandEdit["type"];

export type HeightAt = (x: number, z: number) => number | null;

/** Typical side slopes, run per rise: compacted fill and cut (2:1), a pond's banks (3:1, safe
 * to walk out of), a dug hole such as a cellar excavation (1:2, near the steepest that stands). */
export const DEFAULT_SLOPES = { batter: 2, pond: 3, hole: 0.5, berm: 2 } as const;
/** No side steeper than this (run per rise): a heightfield can't hold vertical walls. */
export const MIN_SIDE = 0.25;
/** How far past its shape an edit's side slopes may run, metres. */
export const MAX_REACH = 60;

/** A point in the shape's own axes (u along its width, v along its depth). */
function local(s: LandShape, x: number, z: number): [number, number] {
  const dx = x - s.x;
  const dz = z - s.z;
  const c = Math.cos(s.rot);
  const sn = Math.sin(s.rot);
  // Blocks turn by rotation_y about +y; undo that turn (as trees.ts does for clearings).
  return [dx * c - dz * sn, dx * sn + dz * c];
}

/** A path's centreline points in the shape's axes (at least one). */
const pathOf = (s: LandShape): [number, number][] => (s.points?.length ? s.points : [[0, 0]]);

/** The nearest point of a polyline to (u, v): its distance, and how far along the line it is. */
export function nearestOnPath(pts: [number, number][], u: number, v: number) {
  if (pts.length === 1) return { dist: Math.hypot(u - pts[0][0], v - pts[0][1]), along: 0 };
  let dist = Infinity;
  let along = 0;
  let run = 0;
  for (let i = 0; i + 1 < pts.length; i++) {
    const [ax, az] = pts[i];
    const [bx, bz] = pts[i + 1];
    const dx = bx - ax;
    const dz = bz - az;
    const len = Math.hypot(dx, dz);
    const t =
      len < 1e-9 ? 0 : Math.min(1, Math.max(0, ((u - ax) * dx + (v - az) * dz) / (len * len)));
    const d = Math.hypot(u - (ax + dx * t), v - (az + dz * t));
    if (d < dist) {
      dist = d;
      along = run + t * len;
    }
    run += len;
  }
  return { dist, along };
}

/** A path shape's centreline in the land frame. */
export function pathLand(s: LandShape): [number, number][] {
  const c = Math.cos(s.rot);
  const sn = Math.sin(s.rot);
  return pathOf(s).map(([u, v]) => [s.x + u * c + v * sn, s.z - u * sn + v * c]);
}

export function pathLength(s: LandShape): number {
  const pts = pathOf(s);
  let len = 0;
  for (let i = 0; i + 1 < pts.length; i++)
    len += Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]);
  return len;
}

/** The path with point i moved to (x, z) in the land frame. */
export function movePathPoint(s: LandShape, i: number, x: number, z: number): LandShape {
  const [u, v] = local(s, x, z);
  const round = (n: number) => Math.round(n * 100) / 100;
  const points = [...pathOf(s)];
  points[i] = [round(u), round(v)];
  return { ...s, points };
}

/** The path with one more point on its end, given in the land frame. */
export function appendPathPoint(s: LandShape, x: number, z: number): LandShape {
  const [u, v] = local(s, x, z);
  const round = (n: number) => Math.round(n * 100) / 100;
  return { ...s, points: [...pathOf(s), [round(u), round(v)]] };
}

/** Signed distance to the shape's edge, metres: negative inside, positive outside. Exact for
 * rectangles, circles and paths; a first-order estimate for other ellipses (exact on the
 * edge). */
export function signedDistance(s: LandShape, x: number, z: number): number {
  const [u, v] = local(s, x, z);
  const a = s.w / 2;
  const b = s.d / 2;
  if (s.kind === "path") return nearestOnPath(pathOf(s), u, v).dist - a;
  if (s.kind === "rect") {
    const qx = Math.abs(u) - a;
    const qz = Math.abs(v) - b;
    const outside = Math.hypot(Math.max(qx, 0), Math.max(qz, 0));
    return outside + Math.min(Math.max(qx, qz), 0);
  }
  const k = Math.hypot(u / a, v / b);
  if (k < 1e-9) return -Math.min(a, b);
  const grad = Math.hypot(u / (a * a), v / (b * b)) / k;
  const d = (k - 1) / grad;
  // Deep inside, the estimate overshoots; no point is further in than the short semi-axis.
  return Math.max(d, -Math.min(a, b));
}

export function inside(s: LandShape, x: number, z: number): boolean {
  return signedDistance(s, x, z) <= 0;
}

/** The ground after one edit, from the ground before it (h) at (x, z). */
export function applyEdit(e: LandEdit, h: number, x: number, z: number): number {
  const sd = signedDistance(e.shape, x, z);
  switch (e.type) {
    case "level": {
      if (sd <= 0) return e.y;
      const walled =
        e.walls?.length && e.shape.kind === "rect" && e.walls.includes(padSide(e.shape, x, z));
      const reach = sd / (walled ? MIN_SIDE : Math.max(e.batter, MIN_SIDE));
      return Math.min(Math.max(h, e.y - reach), e.y + reach);
    }
    case "swale": {
      const run = Math.max(e.side, MIN_SIDE);
      if (sd >= e.depth * run) return h;
      return h - (sd <= 0 ? e.depth : e.depth - sd / run);
    }
    case "dig": {
      if (sd >= 0) return h;
      const down = -sd / Math.max(e.side, MIN_SIDE);
      return Math.min(h, Math.max(e.bottom_y, h - down));
    }
    case "raise": {
      if (sd >= 0) return h;
      return h + Math.min(e.height, -sd / Math.max(e.side, MIN_SIDE));
    }
    case "clear":
    case "plant":
    case "surface":
    case "fence":
    case "lot_line":
    case "note":
    case "easement":
    case "thin":
    case "deck":
      return h;
    case "drive":
      // Its surface depends on the ground along it: see prepareEdit.
      return h;
  }
}

/** Edits that move earth (not clearings, plantings, surfaces or fences). */
export const shapesGround = (e: LandEdit) =>
  e.type === "level" ||
  e.type === "dig" ||
  e.type === "raise" ||
  e.type === "drive" ||
  e.type === "swale";

/** Which side of a rectangle a point outside it is beyond (in the shape's own axes). */
export function padSide(s: LandShape, x: number, z: number): PadSide {
  const [u, v] = local(s, x, z);
  const qx = Math.abs(u) - s.w / 2;
  const qz = Math.abs(v) - s.d / 2;
  return qx > qz ? (u > 0 ? "e" : "w") : v > 0 ? "s" : "n";
}

/** One edit as a function of the ground before it: (h, x, z) => the ground after. */
export function prepareEdit(
  e: LandEdit,
  before: HeightAt,
): (h: number, x: number, z: number) => number {
  if (e.type !== "drive") return (h, x, z) => applyEdit(e, h, x, z);
  const profile = driveProfile(e, before);
  if (!profile) return (h) => h;
  const pts = pathOf(e.shape);
  const half = e.shape.w / 2;
  const batter = Math.max(e.batter, MIN_SIDE);
  return (h, x, z) => {
    const [u, v] = local(e.shape, x, z);
    const { dist, along } = nearestOnPath(pts, u, v);
    const y = profileAt(profile, along);
    if (dist <= half) return y;
    const reach = (dist - half) / batter;
    return Math.min(Math.max(h, y - reach), y + reach);
  };
}

/** The ground with every edit applied, in order. */
export function editedHeightAt(base: HeightAt, edits: readonly LandEdit[]): HeightAt {
  let ground = base;
  for (const e of edits) {
    if (!shapesGround(e)) continue;
    const prev = ground;
    const step = prepareEdit(e, prev);
    ground = (x, z) => {
      const h = prev(x, z);
      return h == null ? null : step(h, x, z);
    };
  }
  return ground;
}

// --- Driveways -------------------------------------------------------------------------------

/** Stations along a driveway's centreline: distance along, and the surface level there. */
export interface DriveProfile {
  s: number[];
  y: number[];
  /** The ground there before the drive, smoothed and not. */
  ground: number[];
  length: number;
}

/** How far either side of a station the ground is averaged, metres: a drive rides over bumps
 * smaller than this (the land's elevation grid is ~2.3 m). */
const DRIVE_SMOOTH = 5;
const DRIVE_STEP = 1;

/**
 * The driveway's profile: the ground along its centreline averaged over ±5 m, then held to
 * the steepest grade allowed, working from its start (the road end) so it leaves the road at
 * the road's level. Where the ground is steeper, the drive cuts in or is built up. Null where
 * part of the line is off the land.
 */
export function driveProfile(e: DriveEdit, before: HeightAt): DriveProfile | null {
  const land = pathLand(e.shape);
  const s: number[] = [];
  const ground: number[] = [];
  let run = 0;
  for (let i = 0; i < land.length; i++) {
    const [ax, az] = land[i];
    if (i + 1 === land.length) {
      const h = before(ax, az);
      if (h == null) return null;
      s.push(run);
      ground.push(h);
      break;
    }
    const [bx, bz] = land[i + 1];
    const len = Math.hypot(bx - ax, bz - az);
    const n = Math.max(1, Math.ceil(len / DRIVE_STEP));
    for (let k = 0; k < n; k++) {
      const t = k / n;
      const h = before(ax + (bx - ax) * t, az + (bz - az) * t);
      if (h == null) return null;
      s.push(run + len * t);
      ground.push(h);
    }
    run += len;
  }
  const smooth = ground.map((_, i) => {
    let sum = 0;
    let n = 0;
    for (let j = 0; j < s.length; j++) {
      if (Math.abs(s[j] - s[i]) > DRIVE_SMOOTH) continue;
      sum += ground[j];
      n++;
    }
    return sum / n;
  });
  const m = Math.max(0.005, e.max_grade);
  const y = [ground[0]];
  for (let i = 1; i < s.length; i++) {
    const dy = m * (s[i] - s[i - 1]);
    y.push(Math.min(y[i - 1] + dy, Math.max(y[i - 1] - dy, smooth[i])));
  }
  return { s, y, ground, length: run };
}

function profileAt(p: DriveProfile, along: number): number {
  const { s, y } = p;
  if (along <= s[0]) return y[0];
  for (let i = 1; i < s.length; i++) {
    if (along <= s[i]) {
      const t = (along - s[i - 1]) / (s[i] - s[i - 1] || 1);
      return y[i - 1] + (y[i] - y[i - 1]) * t;
    }
  }
  return y[y.length - 1];
}

export interface DriveReport {
  lengthM: number;
  /** Steepest and mean grade of the graded surface, and of the ground under the line. */
  maxGrade: number;
  meanGrade: number;
  groundMaxGrade: number;
  /** How far the drive's far end sits above (+) or below (-) the ground there, m. */
  endOffsetM: number;
  /** Rise from start to end, m. */
  riseM: number;
  /** Surfacing: area and volume at its depth. */
  surfaceM2: number;
  surfaceM3: number;
}

/** A grade between stations at least `span` metres apart (the profile's own step is 1 m). */
function steepest(s: number[], y: number[], span = 10) {
  let max = 0;
  for (let i = 0, j = 0; i < s.length; i++) {
    while (j < s.length && s[j] - s[i] < span) j++;
    if (j >= s.length) break;
    max = Math.max(max, Math.abs(y[j] - y[i]) / (s[j] - s[i]));
  }
  if (!max && s.length > 1) max = Math.abs(y[y.length - 1] - y[0]) / (s[s.length - 1] - s[0] || 1);
  return max;
}

export function driveReport(e: DriveEdit, before: HeightAt): DriveReport | null {
  const p = driveProfile(e, before);
  if (!p) return null;
  const last = p.y.length - 1;
  const length = p.length;
  return {
    lengthM: length,
    maxGrade: steepest(p.s, p.y),
    meanGrade: length > 0 ? Math.abs(p.y[last] - p.y[0]) / length : 0,
    groundMaxGrade: steepest(p.s, p.ground),
    endOffsetM: p.y[last] - p.ground[last],
    riseM: p.y[last] - p.y[0],
    surfaceM2: length * e.shape.w,
    surfaceM3: length * e.shape.w * e.depth,
  };
}

/** Typical surfacing depths and colours (design choices, labelled as such in the panel). */
export const DRIVE_SURFACES: Record<DriveSurface, { label: string; depth: number; color: string }> =
  {
    gravel: { label: "Gravel", depth: 0.15, color: "#a39d92" },
    paved: { label: "Paved", depth: 0.1, color: "#55575a" },
    dirt: { label: "Dirt track", depth: 0, color: "#8a7458" },
  };

// --- Surfaces and fences -------------------------------------------------------------------

/**
 * Surfaces: what each is drawn as and how deep its material typically goes (design choices,
 * labelled in the panel). Hard surfaces take the mapped trees out of their area.
 */
export const SURFACES: Record<
  SurfaceKind,
  { label: string; depth: number; color: string; clearsTrees: boolean; what: string }
> = {
  lawn: { label: "Lawn", depth: 0.1, color: "#6f8f4e", clearsTrees: false, what: "topsoil" },
  garden: {
    label: "Garden beds",
    depth: 0.3,
    color: "#4f3d2c",
    clearsTrees: true,
    what: "bed mix",
  },
  gravel: { label: "Gravel", depth: 0.1, color: "#a39d92", clearsTrees: true, what: "stone" },
  paving: {
    label: "Paving / patio",
    depth: 0.15,
    color: "#b9b2a5",
    clearsTrees: true,
    what: "base and pavers",
  },
  mulch: { label: "Mulch", depth: 0.08, color: "#6b4a33", clearsTrees: false, what: "mulch" },
};

/** Fences: typical heights and post spacing (design choices). */
export const FENCES: Record<
  FenceKind,
  { label: string; height: number; spacing: number; color: string }
> = {
  wire: { label: "Post and wire", height: 1.2, spacing: 3, color: "#7a6a55" },
  rail: { label: "Split rail", height: 1.2, spacing: 2.4, color: "#8b6e4e" },
  board: { label: "Board (privacy)", height: 1.8, spacing: 2.4, color: "#9a7b58" },
  deer: { label: "Deer fence", height: 2.4, spacing: 4, color: "#5f5a52" },
};

/** Where a fence's posts stand, in the land frame: every post_spacing along it, and every
 * corner. */
export function fencePosts(e: FenceEdit): [number, number][] {
  const land = pathLand(e.shape);
  if (land.length < 2) return land;
  const sp = Math.max(0.5, e.post_spacing);
  const out: [number, number][] = [land[0]];
  for (let i = 0; i + 1 < land.length; i++) {
    const [ax, az] = land[i];
    const [bx, bz] = land[i + 1];
    const len = Math.hypot(bx - ax, bz - az);
    const n = Math.max(1, Math.ceil(len / sp - 1e-9));
    for (let k = 1; k <= n; k++) out.push([ax + ((bx - ax) * k) / n, az + ((bz - az) * k) / n]);
  }
  return out;
}

/** What draws on the ground at (x, z): the last surface or driveway there, as a colour. */
export function surfaceColorAt(edits: readonly LandEdit[], x: number, z: number): string | null {
  for (let i = edits.length - 1; i >= 0; i--) {
    const e = edits[i];
    if (e.type === "surface" && inside(e.shape, x, z)) return SURFACES[e.material].color;
    if (e.type === "drive" && inside(e.shape, x, z)) return DRIVE_SURFACES[e.surface].color;
  }
  return null;
}

/** The shape's corners or a ring of points on its edge. */
export function outline(s: LandShape, segments = 48): [number, number][] {
  const c = Math.cos(s.rot);
  const sn = Math.sin(s.rot);
  // Inverse of `local`: from the shape's axes back to the land frame.
  const toLand = (u: number, v: number): [number, number] => [
    s.x + u * c + v * sn,
    s.z - u * sn + v * c,
  ];
  const a = s.w / 2;
  const b = s.d / 2;
  if (s.kind === "rect") {
    return [toLand(-a, -b), toLand(a, -b), toLand(a, b), toLand(-a, b)];
  }
  if (s.kind === "path" && pathOf(s).length > 1)
    return corridor(pathOf(s), a).map(([u, v]) => toLand(u, v));
  const pts: [number, number][] = [];
  for (let i = 0; i < segments; i++) {
    const t = (i / segments) * Math.PI * 2;
    pts.push(toLand(Math.cos(t) * a, Math.sin(t) * b));
  }
  return pts;
}

/** A polyline's outline at half-width `a` either side: down its left, back up its right, the
 * corners mitred (capped at three widths, so sharp turns don't spike). */
function corridor(raw: [number, number][], a: number): [number, number][] {
  const pts = raw.filter((p, i) => i === 0 || Math.hypot(p[0] - raw[i - 1][0], p[1] - raw[i - 1][1]) > 1e-6);
  if (pts.length < 2) {
    const [u, v] = pts[0];
    return Array.from({ length: 24 }, (_, i) => [u + a * Math.cos((i / 24) * 2 * Math.PI), v + a * Math.sin((i / 24) * 2 * Math.PI)]);
  }
  const normal = (i: number): [number, number] => {
    const [dx, dz] = [pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]];
    const l = Math.hypot(dx, dz);
    return [-dz / l, dx / l];
  };
  const left: [number, number][] = [];
  const right: [number, number][] = [];
  for (let i = 0; i < pts.length; i++) {
    const n0 = normal(Math.max(0, i - 1));
    const n1 = normal(Math.min(pts.length - 2, i));
    let [nx, nz] = [n0[0] + n1[0], n0[1] + n1[1]];
    const l = Math.hypot(nx, nz) || 1;
    [nx, nz] = [nx / l, nz / l];
    const k = Math.min(3, 1 / Math.max(1e-3, nx * n1[0] + nz * n1[1]));
    left.push([pts[i][0] + nx * a * k, pts[i][1] + nz * a * k]);
    right.push([pts[i][0] - nx * a * k, pts[i][1] - nz * a * k]);
  }
  return [...left, ...right.reverse()];
} // prettier-ignore

/** The shape's axis-aligned bounds, grown by `margin`: [minX, minZ, maxX, maxZ]. */
export function shapeBounds(s: LandShape, margin = 0): [number, number, number, number] {
  const pts = outline(s, 32);
  const xs = pts.map((p) => p[0]);
  const zs = pts.map((p) => p[1]);
  return [
    Math.min(...xs) - margin,
    Math.min(...zs) - margin,
    Math.max(...xs) + margin,
    Math.max(...zs) + margin,
  ];
}

export function shapeArea(s: LandShape): number {
  if (s.kind === "path") return pathLength(s) * s.w;
  return s.kind === "rect" ? s.w * s.d : (Math.PI * s.w * s.d) / 4;
}

/** Points on a regular grid over the shape (cell centres), with each cell's area. */
function samplesIn(s: LandShape, step: number) {
  const [x0, z0, x1, z1] = shapeBounds(s);
  const pts: [number, number][] = [];
  for (let x = x0 + step / 2; x < x1; x += step) {
    for (let z = z0 + step / 2; z < z1; z += step) if (inside(s, x, z)) pts.push([x, z]);
  }
  return pts;
}

/** Mean ground height over the shape, or null where part of it is off the land. */
export function meanHeight(base: HeightAt, s: LandShape, step = 0.5): number | null {
  // A path is sampled along its centreline (a grid over its bounding box would be mostly
  // off the path, and very fine for a narrow one).
  const pts =
    s.kind === "path" ? alongPath(s, 1) : samplesIn(s, Math.min(step, Math.max(s.w, s.d) / 8));
  if (!pts.length) return null;
  let sum = 0;
  for (const [x, z] of pts) {
    const h = base(x, z);
    if (h == null) return null;
    sum += h;
  }
  return sum / pts.length;
}

/** Points every `step` metres along a path's centreline, in the land frame. */
function alongPath(s: LandShape, step: number): [number, number][] {
  const land = pathLand(s);
  const out: [number, number][] = [land[0]];
  for (let i = 0; i + 1 < land.length; i++) {
    const [ax, az] = land[i];
    const [bx, bz] = land[i + 1];
    const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / step));
    for (let k = 1; k <= n; k++) out.push([ax + ((bx - ax) * k) / n, az + ((bz - az) * k) / n]);
  }
  return out;
}

/** The lowest ground on the shape's edge: a pond's water can't stand higher without spilling. */
export function rimLow(base: HeightAt, s: LandShape): number | null {
  let lo = Infinity;
  for (const [x, z] of outline(s, 96)) {
    const h = base(x, z);
    if (h == null) return null;
    lo = Math.min(lo, h);
  }
  // A rectangle's outline is its corners: walk its edges too.
  if (s.kind === "rect") {
    const pts = outline(s);
    for (let i = 0; i < 4; i++) {
      const [ax, az] = pts[i];
      const [bx, bz] = pts[(i + 1) % 4];
      for (let t = 0; t <= 1; t += 0.05) {
        const h = base(ax + (bx - ax) * t, az + (bz - az) * t);
        if (h != null) lo = Math.min(lo, h);
      }
    }
  }
  return lo;
}

/** How far an edit can change the ground outside its shape, given the ground (metres). */
export function editReach(e: LandEdit, base: HeightAt): number {
  if (e.type === "drive") {
    // The side slopes run until they meet the ground: batter x the biggest difference between
    // the drive's surface and the ground beside it.
    const p = driveProfile(e, base);
    if (!p) return 0;
    const land = pathLand(e.shape);
    const off = e.shape.w / 2 + 3;
    let diff = 0;
    let run = 0;
    for (let i = 0; i < land.length; i++) {
      const [ax, az] = land[i];
      const [bx, bz] = land[Math.min(i + 1, land.length - 1)];
      const len = Math.hypot(bx - ax, bz - az);
      const [nx, nz] = len > 1e-9 ? [-(bz - az) / len, (bx - ax) / len] : [1, 0];
      // The centreline and the ground a little way out on either side, every 2 m.
      for (let t = 0; t <= len; t += 2) {
        const f = t / (len || 1);
        const [cx, cz] = [ax + (bx - ax) * f, az + (bz - az) * f];
        const y = profileAt(p, run + t);
        for (const k of [-1, 0, 1]) {
          const g = base(cx + nx * off * k, cz + nz * off * k);
          if (g != null) diff = Math.max(diff, Math.abs(g - y));
        }
        if (len < 1e-9) break;
      }
      run += len;
    }
    return Math.min(MAX_REACH, diff * Math.max(e.batter, MIN_SIDE) + 0.5);
  }
  if (e.type === "swale") return e.depth * Math.max(e.side, MIN_SIDE) + 0.5;
  if (e.type !== "level") return 0;
  // A pad's slopes run until they meet the ground: at most batter x the biggest height
  // difference near it. Look a little way out to find it.
  let diff = 0;
  const [x0, z0, x1, z1] = shapeBounds(e.shape, 2 * e.batter + 2);
  const step = Math.max(0.5, Math.max(x1 - x0, z1 - z0) / 60);
  for (let x = x0; x <= x1; x += step) {
    for (let z = z0; z <= z1; z += step) {
      const h = base(x, z);
      if (h != null) diff = Math.max(diff, Math.abs(h - e.y));
    }
  }
  return Math.min(MAX_REACH, diff * Math.max(e.batter, MIN_SIDE) + 0.5);
}

/** The area an edit touches (shape plus its slopes), for drawing and measuring. */
export function editBounds(e: LandEdit, base: HeightAt): [number, number, number, number] {
  return shapeBounds(e.shape, editReach(e, base) + 0.5);
}

export interface EditVolumes {
  /** Earth dug out and earth placed, m³ (bank measure: before swell or compaction). */
  cutM3: number;
  fillM3: number;
  /** Deepest cut and highest fill, m. */
  maxCutM: number;
  maxFillM: number;
  /** Ground disturbed (changed by more than 2 cm), m². */
  areaM2: number;
  /** Water held, m³, and its surface area, m² (ponds). */
  waterM3: number;
  waterAreaM2: number;
}

/**
 * Cut and fill for one edit, against the ground the earlier edits left (`before`), sampled on
 * a 0.25-0.5 m grid over everything it touches. Null when part of that area is off the land.
 */
export function editVolumes(e: LandEdit, before: HeightAt): EditVolumes | null {
  const apply = prepareEdit(e, before);
  const [x0, z0, x1, z1] = editBounds(e, before);
  const span = Math.max(x1 - x0, z1 - z0);
  const step = Math.min(0.5, Math.max(0.25, span / 400));
  const cell = step * step;
  let cut = 0;
  let fill = 0;
  let maxCut = 0;
  let maxFill = 0;
  let area = 0;
  let water = 0;
  let waterArea = 0;
  for (let x = x0 + step / 2; x < x1; x += step) {
    for (let z = z0 + step / 2; z < z1; z += step) {
      const h0 = before(x, z);
      if (h0 == null) {
        if (inside(e.shape, x, z)) return null;
        continue;
      }
      const h1 = apply(h0, x, z);
      const dh = h1 - h0;
      if (dh < 0) {
        cut -= dh * cell;
        maxCut = Math.max(maxCut, -dh);
      } else {
        fill += dh * cell;
        maxFill = Math.max(maxFill, dh);
      }
      if (Math.abs(dh) > 0.02) area += cell;
      if (e.type === "dig" && e.water_y != null && h1 < e.water_y && inside(e.shape, x, z)) {
        water += (e.water_y - h1) * cell;
        waterArea += cell;
      }
    }
  }
  return {
    cutM3: cut,
    fillM3: fill,
    maxCutM: maxCut,
    maxFillM: maxFill,
    areaM2: area,
    waterM3: water,
    waterAreaM2: waterArea,
  };
}

/** Volumes for every edit, each against the ground before it. */
export function allVolumes(base: HeightAt, edits: readonly LandEdit[]) {
  return edits.map((e, i) => editVolumes(e, editedHeightAt(base, edits.slice(0, i))));
}

const newId = () => Math.random().toString(36).slice(2, 10);

export interface NewEditOptions {
  /** Pond depth or hole depth below the mean ground, berm height, metres. */
  depth?: number;
  height?: number;
  /** Water depth over the bottom, for a pond (capped at the lowest point of its rim). */
  water?: number | null;
  side?: number;
  name?: string;
}

/**
 * A new edit at a shape, with its levels taken from the ground under it: a pad at the ground's
 * mean (so cut and fill roughly balance), a pond or hole `depth` below the mean. Null when the
 * shape is off the land.
 */
export function newEdit(
  type: LandEditType | "pond" | "hole" | "path" | "pool",
  shape: LandShape,
  ground: HeightAt,
  opts: NewEditOptions = {},
): LandEdit | null {
  const mean = meanHeight(ground, shape);
  if (mean == null) return null;
  const id = newId();
  const name = opts.name ?? null;
  const round = (v: number) => Math.round(v * 100) / 100;
  switch (type) {
    case "level":
      return {
        id,
        name,
        shape,
        type: "level",
        y: round(mean),
        batter: opts.side ?? DEFAULT_SLOPES.batter,
      };
    case "swale":
      return { id, name, shape, type: "swale", depth: opts.depth ?? 0.4, side: opts.side ?? 3 };
    case "pool": {
      // A pool: straight sides, 1.6 m deep, the water 15 cm under the lowest point of its rim.
      const rim = rimLow(ground, shape) ?? mean;
      return {
        id,
        name: name ?? "Pool",
        shape,
        type: "dig",
        bottom_y: round(mean - (opts.depth ?? 1.6)),
        side: MIN_SIDE,
        water_y: round(rim - 0.15),
      };
    }
    case "pond":
    case "hole":
    case "dig": {
      const pond = type !== "hole";
      const bottom = round(mean - (opts.depth ?? (pond ? 1.5 : 2.5)));
      let water: number | null = null;
      if (pond && opts.water !== null) {
        const rim = rimLow(ground, shape) ?? mean;
        water = round(Math.min(bottom + (opts.water ?? (opts.depth ?? 1.5) - 0.3), rim - 0.15));
        if (water <= bottom) water = null;
      }
      return {
        id,
        name,
        shape,
        type: "dig",
        bottom_y: bottom,
        side: opts.side ?? (pond ? DEFAULT_SLOPES.pond : DEFAULT_SLOPES.hole),
        water_y: water,
      };
    }
    case "raise":
      return {
        id,
        name,
        shape,
        type: "raise",
        height: opts.height ?? 1,
        side: opts.side ?? DEFAULT_SLOPES.berm,
      };
    case "clear":
      return { id, name, shape, type: "clear" };
    case "plant":
      return {
        id,
        name,
        shape,
        type: "plant",
        kind: "fruit",
        spacing: TREE_KINDS.fruit.spacing,
        height: TREE_KINDS.fruit.height,
      };
    case "drive":
      return {
        id,
        name,
        shape,
        type: "drive",
        max_grade: 0.1,
        batter: opts.side ?? DEFAULT_SLOPES.batter,
        surface: "gravel",
        depth: DRIVE_SURFACES.gravel.depth,
      };
    case "surface":
    case "path": {
      const material: SurfaceKind = type === "path" ? "gravel" : "lawn";
      return { id, name, shape, type: "surface", material, depth: SURFACES[material].depth };
    }
    case "lot_line":
      return { id, name, shape, type: "lot_line" };
    case "note":
      return { id, name, shape, type: "note", text: "" };
    case "easement":
      return { id, name, shape, type: "easement", purpose: "access" };
    case "thin":
      return { id, name, shape, type: "thin", gap_m: 3.048 };
    case "deck": {
      // A step up from the highest ground under it: one riser.
      let hi = -Infinity;
      for (const [cx, cz] of outline(shape)) hi = Math.max(hi, ground(cx, cz) ?? -Infinity);
      return { id, name, shape, type: "deck", y: round((Number.isFinite(hi) ? hi : mean) + 0.18) };
    }
    case "fence":
      return {
        id,
        name,
        shape,
        type: "fence",
        kind: "wire",
        height: FENCES.wire.height,
        post_spacing: FENCES.wire.spacing,
      };
  }
}

/** A short label: "Pond", "Level pad", from the edit's name or its kind. */
export function editLabel(e: LandEdit): string {
  if (e.name) return e.name;
  switch (e.type) {
    case "level":
      return "Level pad";
    case "dig":
      return e.water_y != null ? "Pond" : e.side < 1 ? "Excavation" : "Dug basin";
    case "raise":
      return "Berm";
    case "clear":
      return "Cleared trees";
    case "plant":
      return { fruit: "Orchard", shade: "Shade trees", conifer: "Windbreak" }[e.kind];
    case "drive":
      return e.surface === "dirt" ? "Track" : "Driveway";
    case "surface":
      return e.shape.kind === "path"
        ? `${SURFACES[e.material].label} path`
        : SURFACES[e.material].label;
    case "fence":
      return FENCES[e.kind].label;
    case "lot_line":
      return "Lot line";
    case "easement":
      return e.purpose === "access" ? "Access easement" : "Utility easement";
    case "thin":
      return "Thinned trees";
    case "deck":
      return "Deck";
    case "swale":
      return e.side >= 2 ? "Swale" : "Ditch";
    case "note":
      return e.text.trim().split("\n")[0].slice(0, 40) || "Note";
  }
}

/** Trees standing here come out: the shape of a clearing, or of any edit that moves earth
 * (grown by its slopes), since a dug or filled patch can't keep its trees. */
export function clearsTrees(e: LandEdit, base: HeightAt): LandShape | null {
  if (
    e.type === "plant" ||
    e.type === "fence" ||
    e.type === "lot_line" ||
    e.type === "note" ||
    e.type === "easement" ||
    e.type === "thin" ||
    e.type === "deck"
  )
    return null;
  if (e.type === "clear") return e.shape;
  if (e.type === "surface") return SURFACES[e.material].clearsTrees ? e.shape : null;
  const grow = e.type === "level" || e.type === "drive" ? Math.min(editReach(e, base), 20) : 1;
  return { ...e.shape, w: e.shape.w + 2 * grow, d: e.shape.d + 2 * grow };
}

/** Where each tool starts, before it's sized: a shape centred on the click. */
export function defaultShape(
  tool: LandEditType | "pond" | "hole" | "path" | "pool" | "move",
  x: number,
  z: number,
): LandShape {
  switch (tool) {
    // Paths start as their first point; each click adds the next. A single-lane drive is
    // about 3.6 m (12 ft) wide, a garden path 1.2 m.
    case "drive":
      return { kind: "path", x, z, w: 3.6, d: 3.6, rot: 0, points: [[0, 0]] };
    case "path":
      return { kind: "path", x, z, w: 1.2, d: 1.2, rot: 0, points: [[0, 0]] };
    case "fence":
    case "lot_line":
      return { kind: "path", x, z, w: 0.3, d: 0.3, rot: 0, points: [[0, 0]] };
    case "surface":
      return { kind: "rect", x, z, w: 8, d: 6, rot: 0 };
    case "note":
      return { kind: "ellipse", x, z, w: 3, d: 3, rot: 0 };
    case "swale":
      return { kind: "path", x, z, w: 1, d: 1, rot: 0, points: [[0, 0]] };
    case "easement":
      return { kind: "path", x, z, w: 6.1, d: 6.1, rot: 0, points: [[0, 0]] };
    case "thin":
      return { kind: "ellipse", x, z, w: 60, d: 60, rot: 0 };
    case "deck":
      return { kind: "rect", x, z, w: 4.88, d: 3.66, rot: 0 };
    case "pool":
      return { kind: "rect", x, z, w: 10, d: 5, rot: 0 };
    case "pond":
      return { kind: "ellipse", x, z, w: 18, d: 13, rot: 0 };
    case "hole":
      return { kind: "rect", x, z, w: 10, d: 8, rot: 0 };
    case "raise":
      return { kind: "rect", x, z, w: 24, d: 4, rot: 0 };
    case "clear":
      return { kind: "ellipse", x, z, w: 30, d: 30, rot: 0 };
    case "plant":
      return { kind: "rect", x, z, w: 36, d: 24, rot: 0 };
    default:
      return { kind: "rect", x, z, w: 16, d: 12, rot: 0 };
  }
}

/**
 * Typical mature sizes, for drawing planted trees (a design choice, not a measurement): a
 * semi-dwarf fruit tree about 4 m tall and as wide, a shade tree ~10 m with a ~8 m crown, a
 * windbreak conifer ~12 m with a narrow ~4 m crown. Crown is a radius, as the land's trees.
 */
export const TREE_KINDS: Record<TreeKind, { height: number; crown: number; spacing: number }> = {
  fruit: { height: 4, crown: 2, spacing: 6 },
  shade: { height: 10, crown: 4, spacing: 10 },
  conifer: { height: 12, crown: 2, spacing: 4 },
};

/**
 * Where a planting's trees stand ([east, south, height, crown radius], as the land's trees): one
 * row down the middle of a shape narrower than two spacings, else offset rows filling it, each
 * tree at least half its crown inside the edge.
 */
export function plantPoints(e: PlantEdit): [number, number, number, number][] {
  const size = TREE_KINDS[e.kind];
  const h = e.height;
  const crown = (size.crown * h) / size.height;
  const sp = Math.max(1, e.spacing);
  if (e.shape.kind === "path") {
    // A hedgerow or windbreak along the line: a tree every spacing, from end to end.
    const fence = fencePosts({ ...e, type: "fence", kind: "wire", height: h, post_spacing: sp });
    return fence.map(([x, z]) => [x, z, h, crown]);
  }
  const c = Math.cos(e.shape.rot);
  const sn = Math.sin(e.shape.rot);
  const at = (u: number, v: number): [number, number] => [
    e.shape.x + u * c + v * sn,
    e.shape.z - u * sn + v * c,
  ];
  const out: [number, number, number, number][] = [];
  const a = e.shape.w / 2;
  const b = e.shape.d / 2;
  const alongU = a >= b;
  const long = alongU ? a : b;
  const short = alongU ? b : a;
  if (2 * short < 2 * sp) {
    // Half a crown in from each end, as across a wide shape.
    const n = Math.max(1, Math.floor(Math.max(0, 2 * long - crown) / sp) + 1);
    const start = -((n - 1) * sp) / 2;
    for (let i = 0; i < n; i++) {
      const t = start + i * sp;
      const [x, z] = alongU ? at(t, 0) : at(0, t);
      if (inside(e.shape, x, z)) out.push([x, z, h, crown]);
    }
    return out;
  }
  const rowGap = sp * 0.866; // offset rows: every tree the same distance from its neighbours
  const rows = Math.floor((2 * b) / rowGap) + 1;
  const v0 = -((rows - 1) * rowGap) / 2;
  for (let r = 0; r < rows; r++) {
    const v = v0 + r * rowGap;
    const shift = r % 2 ? sp / 2 : 0;
    for (let u = -a + ((a * 2) % sp) / 2 + shift; u <= a; u += sp) {
      const [x, z] = at(u, v);
      if (signedDistance(e.shape, x, z) <= -crown / 2) out.push([x, z, h, crown]);
    }
  }
  return out;
}
