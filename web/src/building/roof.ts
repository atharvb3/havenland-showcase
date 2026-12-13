import { eaveHeight, EXTERIOR_WALL, type BuildingPlan, type Dormer } from "./plan";

/**
 * A plan's roof as planar faces, the same shape the 3D model draws (building/mesh.ts): eaves
 * at the walls' outer faces plus the overhang, the roof line crossing wall height at the wall
 * face. Points are [x east, y up, z south] in metres, centred on the footprint, for the
 * takeoff (roofing area) and the IFC export (a sloped slab per face).
 */

export type P3 = [number, number, number];

export function roofFaces(plan: BuildingPlan): P3[][] {
  const { roof } = plan;
  const alongX = roof.ridge === "x";
  const W = alongX ? plan.width : plan.depth;
  const D = alongX ? plan.depth : plan.width;
  const t = EXTERIOR_WALL;
  const o = roof.overhang;
  const p = (roof.pitch_deg * Math.PI) / 180;
  const ex = W / 2 + t / 2 + o;
  const ez = D / 2 + t / 2 + o;
  const H = eaveHeight(plan);
  const y0 = H - o * Math.tan(p); // the eave, below wall height by the overhang's drop
  let faces: P3[][];
  if (roof.type === "flat" || roof.pitch_deg <= 0) {
    faces = [[[-ex, H, -ez], [ex, H, -ez], [ex, H, ez], [-ex, H, ez]]];
  } else if (roof.type === "shed") {
    // One slope, high on the north, down to the south eave.
    const top = y0 + 2 * ez * Math.tan(p);
    faces = [[[-ex, top, -ez], [ex, top, -ez], [ex, y0, ez], [-ex, y0, ez]]];
  } else if (roof.type === "gable") {
    const r = y0 + ez * Math.tan(p);
    faces = [
      [[-ex, y0, -ez], [ex, y0, -ez], [ex, r, 0], [-ex, r, 0]],
      [[ex, y0, ez], [-ex, y0, ez], [-ex, r, 0], [ex, r, 0]],
    ];
  } else {
    // Hip: four faces at the same pitch, meeting on a ridge (or a point on a square plan).
    const r = y0 + ez * Math.tan(p);
    const rl = Math.max(ex - ez, 0);
    const SW: P3 = [-ex, y0, ez];
    const SE: P3 = [ex, y0, ez];
    const NE: P3 = [ex, y0, -ez];
    const NW: P3 = [-ex, y0, -ez];
    const RW: P3 = [-rl, r, 0];
    const RE: P3 = [rl, r, 0];
    faces = [
      [SW, SE, RE, RW],
      [NE, NW, RW, RE],
      [SE, NE, RE],
      [NW, SW, RW],
    ];
  }
  // A ridge along y: the same roof turned a quarter (x -> z, z -> -x).
  return alongX ? faces : faces.map((f) => f.map(([x, y, z]) => [z, y, -x] as P3));
} // prettier-ignore

/** Area of a planar 3D polygon (half the length of the summed cross products). */
export function faceArea(face: P3[]): number {
  let sx = 0;
  let sy = 0;
  let sz = 0;
  for (let i = 0; i < face.length; i++) {
    const [ax, ay, az] = face[i];
    const [bx, by, bz] = face[(i + 1) % face.length];
    sx += ay * bz - az * by;
    sy += az * bx - ax * bz;
    sz += ax * by - ay * bx;
  }
  return Math.hypot(sx, sy, sz) / 2;
}

/**
 * The wall above wall height that closes a pitched roof's ends, as the 3D model draws it: a
 * triangle under each end of a gable roof, and for a shed roof a sloped triangle on each side
 * plus the high wall carried up to the roof. Each piece is a chain of [along, height] points on
 * an exterior wall's outside face, from one end at wall height over the top to the other end
 * at wall height; "along" is plan x on the north and south walls, plan y on the east and west.
 * The roof line crosses wall height at the walls' outside faces, so the chains run from one
 * outside corner to the other. Hip and flat roofs need none.
 */
export interface GableInfill {
  wall: "ext-n" | "ext-s" | "ext-e" | "ext-w";
  chain: [number, number][];
}

export function gableInfill(plan: BuildingPlan): GableInfill[] {
  const { roof } = plan;
  if ((roof.type !== "gable" && roof.type !== "shed") || roof.pitch_deg <= 0) return [];
  const t = EXTERIOR_WALL / 2;
  const H = eaveHeight(plan);
  const tan = Math.tan((roof.pitch_deg * Math.PI) / 180);
  const alongX = roof.ridge === "x";
  // The walls across the slope (the gable ends, or a shed's sides) and how long they are.
  const ends: GableInfill["wall"][] = alongX ? ["ext-w", "ext-e"] : ["ext-n", "ext-s"];
  const span = alongX ? plan.depth : plan.width;
  if (roof.type === "gable") {
    const rise = (span / 2 + t) * tan;
    const chain: [number, number][] = [
      [-t, H],
      [span / 2, H + rise],
      [span + t, H],
    ];
    return ends.map((wall) => ({ wall, chain }));
  }
  // Shed: high on the north (ridge "x") or the west (ridge "y"), i.e. at each side's start.
  const rise = (span + 2 * t) * tan;
  const side: [number, number][] = [
    [-t, H],
    [-t, H + rise],
    [span + t, H],
  ];
  const highLen = alongX ? plan.width : plan.depth;
  const high: [number, number][] = [
    [-t, H],
    [-t, H + rise],
    [highLen + t, H + rise],
    [highLen + t, H],
  ];
  return [
    ...ends.map((wall) => ({ wall, chain: side })),
    { wall: alongX ? "ext-n" : "ext-w", chain: high },
  ];
}

/** The area of an infill piece: its chain closed along the wall top. */
export function chainArea(chain: [number, number][]): number {
  let a = 0;
  for (let i = 0; i < chain.length; i++) {
    const [x0, y0] = chain[i];
    const [x1, y1] = chain[(i + 1) % chain.length];
    a += x0 * y1 - x1 * y0;
  }
  return Math.abs(a) / 2;
}

// --- dormers ---------------------------------------------------------------------------------

/** A shed dormer's roof pitch, degrees: low, so it reaches back far before meeting the roof. */
export const SHED_DORMER_DEG = 12;
export const DORMER = { minWidth: 1.2, minFront: 0.9, maxFront: 2.4, edge: 0.4 } as const;

export interface DormerFaces {
  id: string;
  walls: P3[][];
  roofs: P3[][];
  window: P3[];
  /** Floor under it with headroom (to the attic floor at the top plate), m² of plan. */
  floorM2: number;
  /** How far it reaches back from the wall's outer face, m. */
  depthM: number;
}

/**
 * Each dormer's faces in the same frame as roofFaces ([x east, y up, z south], centred on the
 * footprint, heights over the ground floor). Worked with the ridge along x and the dormer on
 * the south slope, then mirrored and turned into place. Null for a dormer that doesn't fit
 * (dormerProblems says why).
 */
export function dormerFaces(plan: BuildingPlan): DormerFaces[] {
  const { roof } = plan;
  if (roof.type !== "gable" || !roof.dormers?.length) return [];
  const alongX = roof.ridge === "x";
  const W = alongX ? plan.width : plan.depth;
  const D = alongX ? plan.depth : plan.width;
  const t = EXTERIOR_WALL;
  const p = (roof.pitch_deg * Math.PI) / 180;
  const tp = Math.tan(p);
  const H = eaveHeight(plan);
  const run = D / 2 + t / 2; // wall's outer face to the ridge
  const out: DormerFaces[] = [];
  for (const d of roof.dormers) {
    if (dormerProblem(plan, d)) continue;
    const yF = H + d.front;
    const x0 = d.offset - d.width / 2 - W / 2;
    const x1 = d.offset + d.width / 2 - W / 2;
    const zS = run;
    let walls: P3[][];
    let roofs: P3[][];
    let back: number;
    let yTop: number;
    if (d.kind === "shed") {
      const td = Math.tan((SHED_DORMER_DEG * Math.PI) / 180);
      const zB = run - d.front / (tp - td);
      const yB = H + (run - zB) * tp;
      back = zS - zB;
      yTop = yF;
      walls = [
        [[x0, H, zS], [x1, H, zS], [x1, yF, zS], [x0, yF, zS]],
        [[x0, H, zS], [x0, yF, zS], [x0, yB, zB]],
        [[x1, yF, zS], [x1, H, zS], [x1, yB, zB]],
      ];
      const o = 0.15;
      roofs = [[[x0 - o, yF - o * td, zS + o], [x1 + o, yF - o * td, zS + o], [x1 + o, yB, zB], [x0 - o, yB, zB]]];
    } else {
      const xc = (x0 + x1) / 2;
      const yR = yF + (d.width / 2) * tp;
      const zE = run - d.front / tp; // where the eave line meets the main roof
      const zR = run - (yR - H) / tp; // where the ridge does
      back = zS - zR;
      yTop = yR;
      walls = [
        [[x0, H, zS], [x1, H, zS], [x1, yF, zS], [xc, yR, zS], [x0, yF, zS]],
        [[x0, H, zS], [x0, yF, zS], [x0, yF, zE]],
        [[x1, yF, zS], [x1, H, zS], [x1, yF, zE]],
      ];
      roofs = [
        [[x0, yF, zS], [xc, yR, zS], [xc, yR, zR], [x0, yF, zE]],
        [[xc, yR, zS], [x1, yF, zS], [x1, yF, zE], [xc, yR, zR]],
      ];
    }
    void yTop;
    // The window: centred in the front wall, 0.2 m in from each side, from 0.25 m over the
    // wall top to 0.15 m under the front wall's top.
    const wx0 = x0 + 0.2;
    const wx1 = x1 - 0.2;
    const wy0 = H + 0.25;
    const wy1 = yF - 0.15;
    const window: P3[] = [[wx0, wy0, zS + 0.01], [wx1, wy0, zS + 0.01], [wx1, wy1, zS + 0.01], [wx0, wy1, zS + 0.01]];
    // Headroom: the attic floor under the dormer out to where its ceiling (front wall top,
    // then its roof) drops under 7 ft, inside the walls.
    const reach = d.front >= HEADROOM_FULL ? Math.max(0, back - t) : 0;
    const floorM2 = Math.max(0, d.width - 2 * t) * reach;
    // Mirror for the north slope; turn for a ridge along y.
    const north = d.side === "n" || d.side === "w";
    const place = (q: P3): P3 => {
      const m: P3 = north ? [q[0], q[1], -q[2]] : q;
      return alongX ? m : [m[2], m[1], -m[0]];
    };
    const fix = (f: P3[]) => (north ? [...f].reverse() : f).map(place);
    out.push({ id: d.id, walls: walls.map(fix), roofs: roofs.map(fix), window: fix(window), floorM2, depthM: back });
  }
  return out;
} // prettier-ignore

/** 7 ft, as attic.ts's HEADROOM.full (kept here so roof.ts doesn't import the attic). */
const HEADROOM_FULL = 2.134;

/** Why a dormer can't be built as drawn, or null. */
export function dormerProblem(plan: BuildingPlan, d: Dormer): string | null {
  const { roof } = plan;
  const alongX = roof.ridge === "x";
  if (roof.type !== "gable") return "dormers go on a gable roof";
  if (alongX ? d.side !== "n" && d.side !== "s" : d.side !== "e" && d.side !== "w")
    return `a dormer goes on a slope: under this ridge, the ${alongX ? "north or south" : "east or west"} side`;
  const W = alongX ? plan.width : plan.depth;
  if (d.width < DORMER.minWidth) return `a dormer is at least ${DORMER.minWidth} m wide`;
  if (d.front < DORMER.minFront || d.front > DORMER.maxFront) return `a dormer's front is ${DORMER.minFront}-${DORMER.maxFront} m over the wall top`;
  if (d.offset - d.width / 2 < DORMER.edge - 1e-6 || d.offset + d.width / 2 > W - DORMER.edge + 1e-6)
    return `a dormer keeps ${DORMER.edge} m from the roof's ends`;
  const D = alongX ? plan.depth : plan.width;
  const run = D / 2 + EXTERIOR_WALL / 2;
  const tp = Math.tan((roof.pitch_deg * Math.PI) / 180);
  const reach = d.kind === "shed" ? d.front / (tp - Math.tan((SHED_DORMER_DEG * Math.PI) / 180)) : (d.front + (d.width / 2) * tp) / tp;
  if (!(reach > 0) || reach > run - 0.3) return "the dormer is too tall or wide for this roof: it would reach the ridge (a steeper roof, or a lower or narrower dormer)";
  const others = (roof.dormers ?? []).filter((o) => o.id !== d.id && o.side === d.side);
  if (others.some((o) => Math.abs(o.offset - d.offset) < (o.width + d.width) / 2 + 0.3)) return "dormers on one slope keep 0.3 m apart";
  return null;
} // prettier-ignore
