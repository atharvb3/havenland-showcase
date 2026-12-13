import type { Block, BlockType } from "../api/types";
import type { BuildingPlan } from "../building/plan";
import { isBuildingKind, TEMPLATES } from "../building/templates";
import { outsideSize, storeys, validatePlan } from "../building/plan";
import { homesteadFootprint } from "../building/sizes";
import { SEPTIC } from "../building/septic";
import { insideRing, setbackChecks, toRing } from "../building/setbacks";
import { padEarthworks } from "../building/earthworks";
import { existingBlock, type MappedStructure } from "../store/structures";
import { footprintArea } from "../scene/existing";
import { swaleReport } from "../terrain/landwork";
import {
  DRIVE_SURFACES,
  driveReport,
  editedHeightAt,
  editLabel,
  editVolumes,
  FENCES,
  fencePosts,
  inside,
  newEdit,
  outline,
  pathLand,
  pathLength,
  shapeArea,
  shapesGround,
  SURFACES,
  TREE_KINDS,
  type DriveSurface,
  type FenceKind,
  type SurfaceKind,
  type HeightAt,
  type LandEdit,
  type LandShape,
} from "../terrain/edits";

/**
 * The AI site editor's client half. The API turns a described change into a list of the app's
 * own actions; this file builds what the model is shown (the layout and the ground) and then
 * carries the actions out with the app's geometry: blocks from their templates or a drafted
 * plan, land edits from the ground under them, places worked out exactly from "8 m south of
 * the house". Then it measures and checks what came out.
 */

type Direction =
  "north" | "south" | "east" | "west" | "northeast" | "northwest" | "southeast" | "southwest";

export interface Where {
  x?: number;
  z?: number;
  near?: { of: string; dir: Direction; gap: number };
}

export interface ShapeSpec {
  kind?: "rect" | "ellipse";
  w: number;
  d: number;
  turn_deg?: number;
}

interface Base {
  ref?: string;
  name?: string;
}

export type SiteAction = Base &
  (
    | {
        op: "place_block";
        type: BlockType;
        where: Where;
        turn_deg?: number;
        design?: string;
        kw?: number;
      }
    | {
        op: "move_block";
        id: string;
        where?: Where;
        /** Shift from where it stands now ("20 m north"). */
        by?: { dir: Direction; m: number };
        turn_deg?: number;
      }
    | { op: "remove_block"; id: string }
    | { op: "level_pad"; under?: string; margin?: number; where?: Where; shape?: ShapeSpec }
    | {
        op: "dig";
        kind: "pond" | "hole" | "pool";
        where: Where;
        shape: ShapeSpec;
        depth: number;
        water?: boolean;
      }
    | { op: "raise"; where: Where; shape: ShapeSpec; height: number }
    | { op: "clear_trees"; where: Where; shape: ShapeSpec }
    | {
        op: "plant_trees";
        kind: "fruit" | "shade" | "conifer";
        where: Where;
        shape: ShapeSpec;
        spacing?: number;
        height?: number;
      }
    | { op: "remove_edit"; id: string }
    | {
        op: "grade_drive";
        to: string;
        from?: Where;
        via?: Where[];
        width?: number;
        surface?: DriveSurface;
        max_grade_pct?: number;
        shared?: boolean;
      }
    | { op: "lay_surface"; material: SurfaceKind; where: Where; shape: ShapeSpec }
    | { op: "pin_note"; text: string; where: Where }
    | { op: "dig_swale"; along: Where[]; depth?: number; ditch?: boolean }
    | {
        op: "build_fence";
        kind: FenceKind;
        around?: string;
        margin?: number;
        along?: Where[];
        height?: number;
      }
    | { op: "adopt_existing"; structure_id: string; storeys?: number }
    | {
        op: "change_existing";
        id: string;
        storeys?: number;
        add_storeys?: number;
        demolish?: boolean;
      }
  );

const RAD = Math.PI / 180;
/** Up to one decimal, no trailing zero: 2 m, 1.5 m. */
const one = (n: number) => n.toLocaleString(undefined, { maximumFractionDigits: 1 });
const fmt = (n: number, digits = 0) =>
  n.toLocaleString(undefined, { minimumFractionDigits: digits, maximumFractionDigits: digits });

/** A thing on the ground as a turned rectangle or ellipse: centre, half-sizes, turn. */
interface Extent {
  x: number;
  z: number;
  halfW: number;
  halfD: number;
  rot: number;
  ellipse?: boolean;
}

/** Nominal plan-view sizes of the blocks that aren't buildings or homestead blocks, metres. */
const SMALL: Partial<Record<BlockType, { halfW: number; halfD: number }>> = {
  solar_row: { halfW: 5.5, halfD: 1.2 },
  tank: { halfW: 1.5, halfD: 1.5 },
  tree: { halfW: 2.3, halfD: 2.3 },
  well: { halfW: 0.6, halfD: 0.6 },
};

/** A block's footprint. A septic system's covers its tank and its drain field behind it. */
export function blockExtent(
  b: Pick<Block, "type" | "position" | "rotation_y" | "plan" | "existing">,
): Extent {
  const [x, , z] = b.position;
  const rot = b.rotation_y;
  if (b.existing) {
    // The mapped outline's bounding box, in the block's own axes.
    const xs = b.existing.footprint.map((p) => p[0]);
    const zs = b.existing.footprint.map((p) => p[1]);
    const [x0, x1, z0, z1] = [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)];
    const mx = (x0 + x1) / 2;
    const mz = (z0 + z1) / 2;
    return {
      x: x + mx * Math.cos(rot) + mz * Math.sin(rot),
      z: z - mx * Math.sin(rot) + mz * Math.cos(rot),
      halfW: (x1 - x0) / 2,
      halfD: (z1 - z0) / 2,
      rot,
    };
  }
  if (b.plan) {
    const s = outsideSize(b.plan);
    return { x, z, halfW: s.w / 2, halfD: s.d / 2, rot };
  }
  if (b.type === "septic") {
    // Tank at the origin, field centred behind it (block frame, -z): one box over both.
    const front = SEPTIC.tank.depth / 2;
    const back = -SEPTIC.field.centerZ + SEPTIC.field.halfD;
    const mid = (front - back) / 2; // in the block's own z
    return {
      x: x + mid * Math.sin(rot),
      z: z + mid * Math.cos(rot),
      halfW: SEPTIC.field.halfW,
      halfD: (front + back) / 2,
      rot,
    };
  }
  const size = homesteadFootprint(b.type) ?? SMALL[b.type] ?? { halfW: 1, halfD: 1 };
  return { x, z, ...size, rot };
}

function shapeExtent(s: LandShape): Extent {
  return {
    x: s.x,
    z: s.z,
    halfW: s.w / 2,
    halfD: s.d / 2,
    rot: s.rot,
    ellipse: s.kind === "ellipse",
  };
}

/** One row is ten panels, about 4 kW (scene/blocks.ts); above 6 kW an array is split. */
const ROW_KW = 4;
const MAX_ROW_KW = 6;
// The row as drawn (scene/props.ts solarRow): 2.278 m panels at 25°, low edge 0.6 m up.
const ROW_RISE_M = 2.278 * Math.sin((25 * Math.PI) / 180);
const ROW_RUN_M = 2.278 * Math.cos((25 * Math.PI) / 180);

/**
 * Front-to-back distance between solar rows: the row's depth plus the shadow its top edge
 * casts past its low edge at solar noon on the winter solstice (sun 90° − latitude − 23.44°
 * up). Without a latitude, or where the noon sun is under 10° up, twice the row's depth, said.
 */
export function rowPitch(lat?: number): { m: number; why: string } {
  const alt = lat == null ? null : 90 - Math.abs(lat) - 23.44;
  if (alt == null || alt < 10) {
    return {
      m: 3 * ROW_RUN_M,
      why: "twice the row's depth between rows: check winter shading for this latitude",
    };
  }
  const shadow = ROW_RISE_M / Math.tan((alt * Math.PI) / 180);
  return {
    m: ROW_RUN_M + shadow,
    why: `no row shades the next at noon on the shortest day, sun ${Math.round(alt)}° up`,
  };
}

/** Typical state rules of thumb: 100 ft between a well and a septic drain field. */
const WELL_SEPTIC_M = 30.48;

const DIRS: Record<Direction, [number, number]> = {
  north: [0, -1],
  south: [0, 1],
  east: [1, 0],
  west: [-1, 0],
  northeast: [Math.SQRT1_2, -Math.SQRT1_2],
  northwest: [-Math.SQRT1_2, -Math.SQRT1_2],
  southeast: [Math.SQRT1_2, Math.SQRT1_2],
  southwest: [-Math.SQRT1_2, Math.SQRT1_2],
};

/** How far a turned rectangle or ellipse reaches from its centre along a unit direction. */
export function reach(
  e: Pick<Extent, "halfW" | "halfD" | "rot" | "ellipse">,
  ux: number,
  uz: number,
) {
  // The shape's own axes in the land frame, as blocks turn: x → (cos, -sin), z → (sin, cos).
  const a = ux * Math.cos(e.rot) - uz * Math.sin(e.rot);
  const b = ux * Math.sin(e.rot) + uz * Math.cos(e.rot);
  return e.ellipse
    ? Math.hypot(e.halfW * a, e.halfD * b)
    : e.halfW * Math.abs(a) + e.halfD * Math.abs(b);
}

/** Where a new thing of this size goes: x, z as given, or `gap` m clear of what it's near. */
/** The point on segment ab nearest (x, z). */
function nearestOnSegment(
  a: [number, number],
  b: [number, number],
  x: number,
  z: number,
): [number, number] {
  const dx = b[0] - a[0];
  const dz = b[1] - a[1];
  const l2 = dx * dx + dz * dz || 1;
  const t = Math.min(1, Math.max(0, ((x - a[0]) * dx + (z - a[1]) * dz) / l2));
  return [a[0] + dx * t, a[1] + dz * t];
}

export function resolveWhere(
  where: Where,
  own: Pick<Extent, "halfW" | "halfD" | "rot" | "ellipse">,
  lookup: (id: string) => Extent | null,
): [number, number] | string {
  if (where.near) {
    const ref =
      where.near.of === "site" ? { x: 0, z: 0, halfW: 0, halfD: 0, rot: 0 } : lookup(where.near.of);
    if (!ref) return `nothing called ${where.near.of} to place it near`;
    const [ux, uz] = DIRS[where.near.dir];
    const d = reach(ref, ux, uz) + Math.max(0, where.near.gap) + reach(own, ux, uz);
    return [ref.x + ux * d, ref.z + uz * d];
  }
  if (where.x == null || where.z == null) return "no place given";
  return [where.x, where.z];
}

const corners = (e: Extent): [number, number][] =>
  outline(
    {
      kind: e.ellipse ? "ellipse" : "rect",
      x: e.x,
      z: e.z,
      w: 2 * e.halfW,
      d: 2 * e.halfD,
      rot: e.rot,
    },
    24,
  );

/** Whether two turned rectangles overlap (separating axes). */
export function overlaps(a: Extent, b: Extent): boolean {
  const pa = corners({ ...a, ellipse: false });
  const pb = corners({ ...b, ellipse: false });
  for (const poly of [pa, pb]) {
    for (let i = 0; i < poly.length; i++) {
      const [x1, z1] = poly[i];
      const [x2, z2] = poly[(i + 1) % poly.length];
      const nx = z2 - z1;
      const nz = x1 - x2;
      const proj = (p: [number, number][]) => p.map(([x, z]) => x * nx + z * nz);
      const A = proj(pa);
      const B = proj(pb);
      if (Math.max(...A) <= Math.min(...B) + 1e-6 || Math.max(...B) <= Math.min(...A) + 1e-6)
        return false;
    }
  }
  return true;
}

// --- What the model is shown ------------------------------------------------------------

export interface EditContext {
  blocks: {
    id: string;
    type: BlockType;
    name?: string;
    x: number;
    z: number;
    w: number;
    d: number;
    turn_deg: number;
    storeys?: number;
    added_storeys?: number;
    demolish?: boolean;
  }[];
  edits: { id: string; type: string; label: string; x: number; z: number; w: number; d: number }[];
  structures: {
    id: string;
    use: string | null;
    x: number;
    z: number;
    area_m2: number | null;
    height_m: number | null;
  }[];
  parcel: [number, number][] | null;
  terrain: { x: number; z: number; height: number; slope_pct: number | null }[];
  terrain_source: string | null;
}

const r1 = (v: number) => Math.round(v * 10) / 10;

/**
 * The layout as the API sends it to the model: every block's footprint and turn, every land
 * edit, the parcel, and the ground on a 7 x 7 grid over the parcel (or 200 m around the site
 * point) with its slope, so "on the flattest spot" and "in the low ground" can be answered.
 */
export function editContext(opts: {
  blocks: Block[];
  landEdits: LandEdit[];
  parcel: [number, number][] | null;
  heightAt: HeightAt | null;
  source: string | null;
  /** Mapped buildings around the site; those not in the layout are listed, nearest first. */
  structures?: MappedStructure[];
}): EditContext {
  const { blocks, landEdits, parcel, heightAt } = opts;
  const adopted = new Set(blocks.flatMap((b) => (b.existing ? [b.existing.structure_id] : [])));
  const near = (opts.structures ?? [])
    .filter((st) => !adopted.has(st.id) && (!parcel || insideRing(parcel, st.x, st.z)))
    .sort((a, b) => Math.hypot(a.x, a.z) - Math.hypot(b.x, b.z))
    .slice(0, 40);
  const terrain: EditContext["terrain"] = [];
  if (heightAt) {
    const xs = parcel?.map((p) => p[0]) ?? [-100, 100];
    const zs = parcel?.map((p) => p[1]) ?? [-100, 100];
    const [x0, x1, z0, z1] = [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)];
    for (let i = 0; i < 7; i++) {
      for (let j = 0; j < 7; j++) {
        const x = x0 + ((i + 0.5) * (x1 - x0)) / 7;
        const z = z0 + ((j + 0.5) * (z1 - z0)) / 7;
        const h = heightAt(x, z);
        if (h == null) continue;
        const e = heightAt(x + 5, z);
        const w = heightAt(x - 5, z);
        const s = heightAt(x, z + 5);
        const n = heightAt(x, z - 5);
        const slope =
          e != null && w != null && s != null && n != null
            ? Math.hypot((e - w) / 10, (s - n) / 10) * 100
            : null;
        terrain.push({
          x: r1(x),
          z: r1(z),
          height: r1(h),
          slope_pct: slope == null ? null : r1(slope),
        });
      }
    }
  }
  return {
    blocks: blocks.map((b) => {
      const e = blockExtent(b);
      return {
        id: b.id,
        type: b.type,
        ...(b.plan?.name ? { name: b.plan.name } : {}),
        x: r1(b.position[0]),
        z: r1(b.position[2]),
        w: r1(2 * e.halfW),
        d: r1(2 * e.halfD),
        turn_deg: r1(b.rotation_y / RAD),
        ...(b.plan && storeys(b.plan) > 1 ? { storeys: storeys(b.plan) } : {}),
        ...(b.existing
          ? {
              name: b.existing.use ?? undefined,
              storeys: b.existing.storeys ?? undefined,
              added_storeys: b.existing.added_storeys || undefined,
              demolish: b.existing.demolish || undefined,
            }
          : {}),
      };
    }),
    structures: near.map((st) => ({
      id: st.id,
      use: st.use,
      x: r1(st.x),
      z: r1(st.z),
      area_m2: st.area_m2,
      height_m: st.height_m,
    })),
    edits: landEdits.map((e) => ({
      id: e.id,
      type: e.type,
      label: editLabel(e),
      x: r1(e.shape.x),
      z: r1(e.shape.z),
      w: r1(e.shape.w),
      d: r1(e.shape.d),
    })),
    parcel: parcel?.map(([x, z]) => [r1(x), r1(z)] as [number, number]) ?? null,
    terrain,
    terrain_source: opts.source,
  };
}

// --- Carrying the actions out -------------------------------------------------------------

export interface Outcome {
  blocks: Block[];
  landEdits: LandEdit[];
  /** What was done, measured by the app. */
  done: string[];
  /** What couldn't be done, or came out breaking a check. */
  problems: string[];
  /** Worth knowing, not wrong. */
  notes: string[];
}

const newId = () => Math.random().toString(36).slice(2, 10);
const m3 = (v: number) => `${fmt(v, v < 10 ? 1 : 0)} m³`;

function blockLabel(b: Pick<Block, "type" | "plan" | "existing">): string {
  if (b.plan?.name) return b.plan.name;
  if (b.existing) return `the existing ${(b.existing.use ?? "building").toLowerCase()}`;
  return b.type.replace("_", " ");
}

export async function applyActions(
  actions: SiteAction[],
  start: { blocks: Block[]; landEdits: LandEdit[] },
  env: {
    /** The ground before any land edits (the data): edits are measured from it. */
    base: HeightAt;
    parcel: [number, number][] | null;
    /** The site's latitude: spaces solar rows so the one in front doesn't shade the next. */
    lat?: number;
    /** Draft a building's plan from a description; null when the designer can't. */
    design?: (prompt: string) => Promise<BuildingPlan | null>;
    /** Mapped buildings that can be adopted, and where they're mapped from. */
    structures?: MappedStructure[];
    structureSource?: string;
    /** Road centrelines in the land frame (OSM), where a drive can start. */
    roads?: [number, number][][] | null;
  },
): Promise<Outcome> {
  let blocks = [...start.blocks];
  let landEdits = [...start.landEdits];
  const done: string[] = [];
  const problems: string[] = [];
  const notes: string[] = [];
  const refs = new Map<string, { kind: "block" | "edit"; id: string }>();
  const touched = new Set<string>(); // blocks and edits this change made or moved
  const ground = () => editedHeightAt(env.base, landEdits);

  const lookup = (id: string): Extent | null => {
    const ref = refs.get(id);
    const blockId = ref?.kind === "block" ? ref.id : ref ? null : id;
    const editId = ref?.kind === "edit" ? ref.id : ref ? null : id;
    const b = blockId ? blocks.find((x) => x.id === blockId) : undefined;
    if (b) return blockExtent(b);
    const e = editId ? landEdits.find((x) => x.id === editId) : undefined;
    return e ? shapeExtent(e.shape) : null;
  };
  const shapeAt = (spec: ShapeSpec, where: Where, what: string): LandShape | null => {
    const rot = (spec.turn_deg ?? 0) * RAD;
    const at = resolveWhere(
      where,
      { halfW: spec.w / 2, halfD: spec.d / 2, rot, ellipse: spec.kind === "ellipse" },
      lookup,
    );
    if (typeof at === "string") {
      problems.push(`${what}: ${at}; skipped.`);
      return null;
    }
    return { kind: spec.kind ?? "rect", x: at[0], z: at[1], w: spec.w, d: spec.d, rot };
  };
  const addEdit = (edit: LandEdit | null, a: SiteAction, what: string) => {
    if (!edit) {
      problems.push(`${what} is off the detailed land; skipped.`);
      return null;
    }
    if (a.name) edit.name = a.name;
    // Only edits that move earth have volumes to measure (a fence round a parcel would be
    // sampled over the whole parcel for nothing).
    const v = shapesGround(edit)
      ? editVolumes(edit, ground())
      : { cutM3: 0, fillM3: 0, maxCutM: 0, maxFillM: 0, areaM2: 0, waterM3: 0, waterAreaM2: 0 };
    landEdits = [...landEdits, edit];
    touched.add(edit.id);
    if (a.ref) refs.set(a.ref, { kind: "edit", id: edit.id });
    return v;
  };
  const size = (s: LandShape) => `${fmt(s.w)} × ${fmt(s.d)} m`;
  /** Level pads centred under a spot: a building's pad, made by level_pad under it. */
  const padsUnder = (x: number, z: number) =>
    landEdits.filter(
      (e) =>
        e.type === "level" &&
        e.shape.kind === "rect" &&
        Math.hypot(e.shape.x - x, e.shape.z - z) < 0.5,
    );
  const point = (where: Where, what: string): [number, number] | null => {
    const at = resolveWhere(where, { halfW: 0, halfD: 0, rot: 0 }, lookup);
    if (typeof at === "string") {
      problems.push(`${what}: ${at}; skipped.`);
      return null;
    }
    return at;
  };
  /** A path shape through land-frame points. */
  const pathShape = (pts: [number, number][], w: number): LandShape => ({
    kind: "path",
    x: pts[0][0],
    z: pts[0][1],
    w,
    d: w,
    rot: 0,
    points: pts.map(([x, z]) => [
      Math.round((x - pts[0][0]) * 100) / 100,
      Math.round((z - pts[0][1]) * 100) / 100,
    ]),
  });

  for (const a of actions) {
    switch (a.op) {
      case "place_block": {
        let plan: BuildingPlan | null = isBuildingKind(a.type) ? TEMPLATES[a.type]() : null;
        if (a.design && isBuildingKind(a.type)) {
          const drafted = env.design ? await env.design(a.design) : null;
          if (drafted) plan = drafted;
          else problems.push(`Couldn't draft "${a.design}"; used the standard ${a.type} plan.`);
        }
        if (plan && a.name) plan = { ...plan, name: a.name };
        const rot = (a.turn_deg ?? 0) * RAD;
        const own = blockExtent({ type: a.type, position: [0, 0, 0], rotation_y: rot, plan });
        const at = resolveWhere(a.where, own, lookup);
        if (typeof at === "string") {
          problems.push(`${a.type}: ${at}; skipped.`);
          break;
        }
        const block: Block = {
          id: newId(),
          type: a.type,
          position: [at[0], 0, at[1]],
          rotation_y: rot,
          scale: 1,
          kw: a.type === "solar_row" ? (a.kw ?? 4) : null,
          plan,
        };
        // A big array is several rows of about ROW_KW each, one behind another (to the north),
        // far enough apart that a row doesn't shade the next at noon on the shortest day.
        const kw = block.kw ?? 0;
        const rows = a.type === "solar_row" && kw > MAX_ROW_KW ? Math.ceil(kw / ROW_KW) : 1;
        const pitch = rowPitch(env.lat);
        const placed: Block[] = Array.from({ length: rows }, (_, i) =>
          i === 0
            ? { ...block, kw: rows > 1 ? Math.round((kw / rows) * 100) / 100 : block.kw }
            : {
                ...block,
                id: newId(),
                kw: Math.round((kw / rows) * 100) / 100,
                position: [
                  at[0] - Math.sin(rot) * pitch.m * i,
                  0,
                  at[1] - Math.cos(rot) * pitch.m * i,
                ] as [number, number, number],
              },
        );
        blocks = [...blocks, ...placed];
        placed.forEach((b) => touched.add(b.id));
        if (a.ref) refs.set(a.ref, { kind: "block", id: block.id });
        const e = blockExtent(block);
        done.push(
          rows > 1
            ? `Placed ${Math.round(kw * 10) / 10} kW of solar as ${rows} rows of ${Math.round((kw / rows) * 10) / 10} kW, ${fmt(pitch.m, 1)} m apart front to back (${pitch.why}), from ${fmt(at[0])} m E, ${fmt(at[1])} m S.`
            : `Placed ${blockLabel(block)} (${fmt(2 * e.halfW, 1)} × ${fmt(2 * e.halfD, 1)} m) at ${fmt(at[0])} m E, ${fmt(at[1])} m S.`,
        );
        break;
      }
      case "move_block": {
        const b = blocks.find((x) => x.id === a.id);
        if (!b) {
          problems.push(`No block ${a.id} to move.`);
          break;
        }
        const rot = a.turn_deg != null ? a.turn_deg * RAD : b.rotation_y;
        const [x0, z0] = [b.position[0], b.position[2]];
        let [x, z] = [x0, z0];
        if (a.by) {
          const [ux, uz] = DIRS[a.by.dir];
          [x, z] = [x0 + ux * a.by.m, z0 + uz * a.by.m];
        } else if (a.where) {
          const own = blockExtent({ ...b, rotation_y: rot });
          // (A block can't be placed relative to itself.)
          const at = resolveWhere(a.where, own, (id) => (id === b.id ? null : lookup(id)));
          if (typeof at === "string") {
            problems.push(`Moving ${blockLabel(b)}: ${at}; left where it was.`);
            break;
          }
          [x, z] = at;
        }
        blocks = blocks.map((o) =>
          o.id === b.id ? { ...o, position: [x, o.position[1], z], rotation_y: rot } : o,
        );
        touched.add(b.id);
        done.push(
          a.by
            ? `Moved ${blockLabel(b)} ${fmt(a.by.m)} m ${a.by.dir}, to ${fmt(x)} m E, ${fmt(z)} m S.`
            : `Moved ${blockLabel(b)} to ${fmt(x)} m E, ${fmt(z)} m S.`,
        );
        // The level pad it stood on goes with it, levelled again where it lands.
        for (const pad of padsUnder(x0, z0)) {
          landEdits = landEdits.filter((e) => e.id !== pad.id);
          const moved = newEdit("level", { ...pad.shape, x, z, rot }, ground(), {
            name: pad.name ?? undefined,
          });
          if (moved) {
            landEdits = [...landEdits, moved];
            touched.add(moved.id);
            done.push(
              moved.type === "level"
                ? `Moved its level pad with it (levelled at ${fmt(moved.y, 2)} m).`
                : "Moved its level pad with it.",
            );
          } else problems.push("Its level pad would be off the detailed land; removed.");
        }
        break;
      }
      case "remove_block": {
        const b = blocks.find((x) => x.id === a.id);
        if (!b) problems.push(`No block ${a.id} to remove.`);
        else {
          blocks = blocks.filter((x) => x.id !== a.id);
          done.push(`Removed ${blockLabel(b)}.`);
          const pads = padsUnder(b.position[0], b.position[2]);
          if (pads.length) {
            const gone = new Set(pads.map((p) => p.id));
            landEdits = landEdits.filter((e) => !gone.has(e.id));
            done.push("Removed the level pad it stood on.");
          }
        }
        break;
      }
      case "adopt_existing": {
        const st = env.structures?.find((x) => x.id === a.structure_id);
        if (!st) {
          problems.push(`No mapped building ${a.structure_id} to bring in.`);
          break;
        }
        const already = blocks.find((b) => b.existing?.structure_id === st.id);
        if (already) {
          if (a.ref) refs.set(a.ref, { kind: "block", id: already.id });
          break;
        }
        const block = existingBlock(st, env.structureSource ?? "FEMA USA Structures");
        if (a.storeys) block.existing = { ...block.existing!, storeys: a.storeys };
        blocks = [...blocks, block];
        if (a.ref) refs.set(a.ref, { kind: "block", id: block.id });
        const area = fmt(footprintArea(block.existing!.footprint));
        const storeys = a.storeys ? `${a.storeys} storeys` : "storeys unknown";
        done.push(`Brought in ${blockLabel(block)} (${area} m² mapped footprint, ${storeys}).`);
        break;
      }
      case "change_existing": {
        const ref = refs.get(a.id);
        const id = ref?.kind === "block" ? ref.id : a.id;
        const b = blocks.find((x) => x.id === id && x.existing);
        if (!b) {
          problems.push(`No existing building ${a.id} to change.`);
          break;
        }
        const e = { ...b.existing! };
        if (a.storeys) e.storeys = a.storeys;
        if (a.add_storeys != null) e.added_storeys = a.add_storeys;
        if (a.demolish != null) e.demolish = a.demolish;
        blocks = blocks.map((x) => (x.id === b.id ? { ...x, existing: e } : x));
        const label = blockLabel(b);
        if (e.demolish) done.push(`Marked ${label} for demolition.`);
        else if (e.added_storeys && e.storeys == null) {
          problems.push(
            `${label}: its storeys aren't known, so the ${e.added_storeys} added can't be drawn. Set its storeys in the panel.`,
          );
        } else if (e.added_storeys && e.storeys) {
          const plural = e.added_storeys > 1 ? "s" : "";
          const floor = fmt(footprintArea(e.footprint) * e.added_storeys);
          done.push(
            `Added ${e.added_storeys} storey${plural} to ${label}: ${e.storeys} to ${e.storeys + e.added_storeys}, about ${floor} m² of new floor.`,
          );
          notes.push(
            `Whether ${label}'s walls and foundation can carry more floors is a structural engineer's call.`,
          );
        } else {
          const what = [
            a.storeys ? `set to ${a.storeys} storey${a.storeys > 1 ? "s" : ""} now` : null,
            a.add_storeys === 0 ? "no storeys to add" : null,
            a.demolish === false ? "kept (not demolished)" : null,
          ].filter(Boolean);
          done.push(
            `${label[0].toUpperCase()}${label.slice(1)}: ${what.join(", ") || "unchanged"}.`,
          );
        }
        break;
      }
      case "remove_edit": {
        const e = landEdits.find((x) => x.id === a.id);
        if (!e) problems.push(`No land edit ${a.id} to remove.`);
        else {
          landEdits = landEdits.filter((x) => x.id !== a.id);
          done.push(`Removed ${editLabel(e)}.`);
        }
        break;
      }
      case "level_pad": {
        let shape: LandShape | null = null;
        if (a.under) {
          const ext = lookup(a.under);
          if (!ext) {
            problems.push(`Level pad: no building ${a.under} to put it under; skipped.`);
            break;
          }
          const m = a.margin ?? 3;
          shape = {
            kind: "rect",
            x: ext.x,
            z: ext.z,
            w: 2 * (ext.halfW + m),
            d: 2 * (ext.halfD + m),
            rot: ext.rot,
          };
        } else if (a.where && a.shape) {
          shape = shapeAt(a.shape, a.where, "Level pad");
        }
        if (!shape) break;
        const edit = newEdit("level", shape, ground(), { name: a.name });
        const v = addEdit(edit, a, "Level pad");
        if (v && edit?.type === "level")
          done.push(
            `Levelled a ${size(shape)} pad at ${fmt(edit.y, 2)} m: ${m3(v.cutM3)} cut, ${m3(v.fillM3)} fill.`,
          );
        break;
      }
      case "dig": {
        const what = a.kind === "pond" ? "Pond" : a.kind === "pool" ? "Pool" : "Hole";
        const shape = shapeAt(a.shape, a.where, what);
        if (!shape) break;
        const edit = newEdit(a.kind, shape, ground(), {
          depth: a.depth,
          water: a.kind === "pond" && a.water !== false ? undefined : null,
          name: a.name,
        });
        const v = addEdit(edit, a, what);
        if (v)
          done.push(
            `Dug a ${size(shape)} ${a.kind}, ${one(a.depth)} m deep: ${m3(v.cutM3)} of soil${
              v.waterM3 > 0 ? `, holding ${m3(v.waterM3)} of water` : ""
            }.`,
          );
        break;
      }
      case "raise": {
        const shape = shapeAt(a.shape, a.where, "Berm");
        if (!shape) break;
        const v = addEdit(
          newEdit("raise", shape, ground(), { height: a.height, name: a.name }),
          a,
          "Berm",
        );
        if (v)
          done.push(`Raised a ${size(shape)} berm ${one(a.height)} m: ${m3(v.fillM3)} of fill.`);
        break;
      }
      case "clear_trees": {
        const shape = shapeAt(a.shape, a.where, "Clearing");
        if (!shape) break;
        if (addEdit(newEdit("clear", shape, ground(), { name: a.name }), a, "Clearing") !== null)
          done.push(`Cleared the mapped trees from ${size(shape)}.`);
        break;
      }
      case "grade_drive": {
        const target = a.to === "site" ? { x: 0, z: 0, halfW: 0, halfD: 0, rot: 0 } : lookup(a.to);
        if (!target) {
          problems.push(`Driveway: nothing called ${a.to} to run it to; skipped.`);
          break;
        }
        let start: [number, number] | null = null;
        let from = "";
        if (a.from) start = point(a.from, "Driveway start");
        else if (env.roads?.length) {
          // The nearest point on a mapped road.
          let best = Infinity;
          for (const road of env.roads)
            for (let i = 0; i + 1 < road.length; i++) {
              const p = nearestOnSegment(road[i], road[i + 1], target.x, target.z);
              const d = Math.hypot(p[0] - target.x, p[1] - target.z);
              if (d < best) [best, start] = [d, p];
            }
          from = " from the nearest mapped road";
        } else if (env.parcel) {
          let best = Infinity;
          const ring = env.parcel;
          for (let i = 0; i < ring.length; i++) {
            const p = nearestOnSegment(ring[i], ring[(i + 1) % ring.length], target.x, target.z);
            const d = Math.hypot(p[0] - target.x, p[1] - target.z);
            if (d < best) [best, start] = [d, p];
          }
          from = " from the nearest parcel line (no mapped road known)";
        }
        if (!start) {
          if (!a.from)
            problems.push(
              "Driveway: no road or parcel line known to start from; say where it starts. Skipped.",
            );
          break;
        }
        const via = (a.via ?? []).map((v) => point(v, "Driveway bend"));
        if (via.some((v) => !v)) break;
        const pts: [number, number][] = [start, ...(via as [number, number][])];
        // It ends a metre out from the target's edge, on the side it comes from.
        const last = pts[pts.length - 1];
        let [ux, uz] = [last[0] - target.x, last[1] - target.z];
        const l = Math.hypot(ux, uz) || 1;
        [ux, uz] = [ux / l, uz / l];
        const out = target.halfW || target.halfD ? reach(target, ux, uz) + 1 : 0;
        pts.push([target.x + ux * out, target.z + uz * out]);
        const shape = pathShape(pts, a.width ?? 3.6);
        const base = newEdit("drive", shape, ground(), { name: a.name });
        const surface = a.surface ?? "gravel";
        const edit =
          base && base.type === "drive"
            ? {
                ...base,
                surface,
                depth: DRIVE_SURFACES[surface].depth,
                max_grade: (a.max_grade_pct ?? 10) / 100,
                ...(a.shared ? { serves_lots: true } : {}),
              }
            : null;
        const before = ground();
        if (addEdit(edit, a, "Driveway") === null || !edit) break;
        const r = driveReport(edit, before);
        done.push(
          `Graded a ${fmt(pathLength(shape))} m ${DRIVE_SURFACES[surface].label.toLowerCase()} driveway${from}` +
            (r
              ? `, steepest ${one(r.maxGrade * 100)} % (the ground: ${one(r.groundMaxGrade * 100)} %)`
              : "") +
            ".",
        );
        if (r && Math.abs(r.endOffsetM) > 0.3)
          problems.push(
            `Held to ${one(edit.max_grade * 100)} %, the driveway ends ${one(Math.abs(r.endOffsetM))} m ${r.endOffsetM < 0 ? "below" : "above"} the ground: allow a steeper grade or a longer line.`,
          );
        break;
      }
      case "dig_swale": {
        const resolved = a.along.map((v) => point(v, "Swale point"));
        if (!resolved.every(Boolean)) break;
        const shape = pathShape(resolved as [number, number][], a.ditch ? 0.6 : 1);
        const made = newEdit("swale", shape, ground(), {
          name: a.name,
          depth: a.depth ?? 0.4,
          side: a.ditch ? 1 : 3,
        });
        const before = ground();
        const v = addEdit(made, a, a.ditch ? "Ditch" : "Swale");
        if (v && made && made.type === "swale") {
          const r = swaleReport(made, before);
          done.push(
            `Dug a ${fmt(pathLength(shape))} m ${a.ditch ? "ditch" : "swale"}: ${m3(v.cutM3)} of soil` +
              (r ? `, falling ${one(r.gradePct)} %` : "") +
              ".",
          );
          if (r?.pondsAt.length)
            problems.push(
              `The ${a.ditch ? "ditch" : "swale"} would hold water ${r.pondsAt.map((s) => `${fmt(s)} m`).join(", ")} along, behind higher ground.`,
            );
        }
        break;
      }
      case "pin_note": {
        const at = point(a.where, "Note");
        if (!at) break;
        const base = newEdit(
          "note",
          { kind: "ellipse", x: at[0], z: at[1], w: 3, d: 3, rot: 0 },
          ground(),
          {
            name: a.name,
          },
        );
        const edit = base && base.type === "note" ? { ...base, text: a.text.slice(0, 500) } : null;
        if (addEdit(edit, a, "Note") !== null)
          done.push(`Pinned a note: “${a.text.split("\n")[0].slice(0, 60)}”.`);
        break;
      }
      case "lay_surface": {
        const label = SURFACES[a.material].label;
        const shape = shapeAt(a.shape, a.where, label);
        if (!shape) break;
        const base = newEdit("surface", shape, ground(), { name: a.name });
        const edit =
          base && base.type === "surface"
            ? { ...base, material: a.material, depth: SURFACES[a.material].depth }
            : null;
        if (addEdit(edit, a, label) !== null)
          done.push(
            `Laid ${label.toLowerCase()} over ${size(shape)} (${fmt(shapeArea(shape))} m²).`,
          );
        break;
      }
      case "build_fence": {
        let pts: [number, number][] | null = null;
        if (a.around === "parcel") {
          if (!env.parcel) problems.push("Fence: no parcel boundary to run along; skipped.");
          else pts = [...env.parcel, env.parcel[0]];
        } else if (a.around) {
          const e = lookup(a.around);
          if (!e) problems.push(`Fence: nothing called ${a.around} to go round; skipped.`);
          else {
            const m = a.margin ?? 2;
            const ring = corners({ ...e, halfW: e.halfW + m, halfD: e.halfD + m, ellipse: false });
            pts = [...ring, ring[0]];
          }
        } else if (a.along && a.along.length >= 2) {
          const resolved = a.along.map((v) => point(v, "Fence point"));
          if (resolved.every(Boolean)) pts = resolved as [number, number][];
        } else problems.push("Fence: say what it goes round or the points it runs along; skipped.");
        if (!pts) break;
        const base = newEdit("fence", pathShape(pts, 0.3), ground(), { name: a.name });
        const kind = FENCES[a.kind];
        const edit =
          base && base.type === "fence"
            ? { ...base, kind: a.kind, height: a.height ?? kind.height, post_spacing: kind.spacing }
            : null;
        if (addEdit(edit, a, "Fence") !== null && edit)
          done.push(
            `Put up ${fmt(pathLength(edit.shape))} m of ${kind.label.toLowerCase()} fence on ${fencePosts(edit).length} posts.`,
          );
        break;
      }
      case "plant_trees": {
        const shape = shapeAt(a.shape, a.where, "Planting");
        if (!shape) break;
        const base = newEdit("plant", shape, ground(), { name: a.name });
        const kind = TREE_KINDS[a.kind];
        const edit =
          base && base.type === "plant"
            ? {
                ...base,
                kind: a.kind,
                spacing: a.spacing ?? kind.spacing,
                height: a.height ?? kind.height,
              }
            : null;
        if (addEdit(edit, a, "Planting") !== null && edit)
          done.push(
            `Planted ${editLabel(edit).toLowerCase()} over ${size(shape)}, ${one(edit.spacing)} m apart.`,
          );
        break;
      }
    }
  }

  // --- Checks on what came out ---
  const at = ground();
  for (const b of blocks.filter((x) => touched.has(x.id))) {
    const e = blockExtent(b);
    const label = blockLabel(b);
    if (env.parcel && corners(e).some(([x, z]) => !insideRing(env.parcel!, x, z)))
      problems.push(`${label} reaches outside the parcel.`);
    for (const o of blocks) {
      if (o.id === b.id || o.type === "tree" || b.type === "tree") continue;
      if (overlaps(e, blockExtent(o))) problems.push(`${label} overlaps ${blockLabel(o)}.`);
    }
    if (b.plan) {
      const errors = validatePlan(b.plan);
      if (errors.length) problems.push(`${label}'s plan: ${errors[0]}`);
      const pad = padEarthworks(at, e.x, e.z, e.rot, b.plan.width, b.plan.depth);
      if (pad && pad.reliefM > 1)
        notes.push(
          `The ground falls ${fmt(pad.reliefM, 1)} m across ${label}'s footprint: a level pad or a raised floor would be needed.`,
        );
      if (!pad) problems.push(`${label} is partly off the detailed land.`);
    }
  }
  for (const e of landEdits.filter((x) => touched.has(x.id))) {
    // A line (fence, drive) is checked along its centreline, allowing half a metre: a fence
    // on the property line is on it, not over it.
    const pts = e.shape.kind === "path" ? pathLand(e.shape) : outline(e.shape, 24);
    const slack = e.shape.kind === "path" ? 0.5 : 0;
    if (
      env.parcel &&
      pts.some(([x, z]) => !insideRing(env.parcel!, x, z) && toRing(env.parcel!, x, z) > slack)
    )
      problems.push(`${editLabel(e)} reaches outside the parcel.`);
    // A pad that only catches part of a building: the rest stands on the old slope.
    if (e.type === "level") {
      for (const b of blocks.filter((x) => x.plan || x.type === "barn")) {
        const ext = blockExtent(b);
        if (!overlaps(ext, shapeExtent(e.shape))) continue;
        if (corners(ext).some(([x, z]) => !inside(e.shape, x, z)))
          problems.push(`${editLabel(e)} covers only part of ${blockLabel(b)}'s footprint.`);
      }
    }
  }
  for (const c of setbackChecks({ blocks, boundary: env.parcel, heightAt: at })) {
    if (c.status === "fail") problems.push(`${c.label}: ${c.value} (${c.rule}).`);
  }
  // A problem can be found twice (two new buildings overlapping each other).
  // A well this change placed or moved near a septic system (or a septic near a well):
  // typical state rules ask 100 ft (30 m) from a drain field. A warning, not a refusal.
  const wells = blocks.filter((b) => b.type === "well");
  const septics = blocks.filter((b) => b.type === "septic");
  for (const w of wells) {
    for (const sp of septics) {
      if (!touched.has(w.id) && !touched.has(sp.id)) continue;
      const d = Math.hypot(w.position[0] - sp.position[0], w.position[2] - sp.position[2]);
      if (d < WELL_SEPTIC_M) {
        problems.push(
          `${blockLabel(w)} is ${fmt(d)} m from ${blockLabel(sp)}: typical state rules ask 100 ft (30 m) from a drain field. Move one, or check your state's rule.`,
        );
      }
    }
  }
  return { blocks, landEdits, done, problems: [...new Set(problems)], notes };
}
