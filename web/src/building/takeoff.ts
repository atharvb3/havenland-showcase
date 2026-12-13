import {
  allRooms,
  deriveWalls,
  EXTERIOR_WALL,
  FLOOR_DEPTH,
  levelPlans,
  netRoomArea,
  outsideSize,
  storeys,
  type BuildingPlan,
} from "./plan";
import { chainArea, dormerFaces, faceArea, gableInfill, roofFaces } from "./roof";

/**
 * A rough materials takeoff from a building's plan: the quantities a builder prices from.
 * Every figure is measured off the plan; the two that need a rule say which (the slab's
 * minimum thickness, and the cost per square foot, with its source). A first look before a
 * builder's estimate, not a bid.
 *
 * One footprint throughout: the outside face of the exterior walls (plan width and depth plus
 * one wall thickness), the same one the IFC slab, the roof's eaves and the site plan use. Gross
 * floor area, slab, perimeter and exterior wall area are measured to it; rooms, ceilings and
 * linings are measured inside the wall faces.
 */

/** IRC R506.1: concrete slab-on-ground floors at least 3½ in (89 mm) thick. */
export const SLAB_M = 0.089;
export const SQFT_PER_M2 = 10.7639;
/**
 * NAHB's analysis of the Census Bureau's Survey of Construction: the median contract price of
 * custom (contractor-built, owner's land) single-family homes started in 2024 was $166 per
 * square foot of finished floor area, land excluded.
 */
export const COST = {
  usdPerSqft: 166,
  source:
    "US median contract price for custom homes started in 2024, land excluded: NAHB analysis of the Census Survey of Construction",
  regions: "Regions differ: the South Atlantic median was $155 and the Middle Atlantic $188",
};

export interface Takeoff {
  /** Gross floor area, to the outside face of the exterior walls (what the cost is priced on). */
  floorM2: number;
  /** Net floor area: the rooms' clear areas, inside the wall faces. */
  netFloorM2: number;
  /** Around the outside face of the exterior walls. */
  perimeterM: number;
  /**
   * Exterior walls on their outside face: gross (full height all round, plus the gable or
   * shed-end infill up to the roof) and net of windows and doors.
   */
  extWallGrossM2: number;
  extWallNetM2: number;
  /** The gable or shed-end infill above wall height, included in the gross. */
  gableM2: number;
  /** Interior walls, one face, between the faces of the walls they meet, net of doorways. */
  intWallM2: number;
  windows: number;
  /** Windows only; glass doors count as exterior doors. */
  windowM2: number;
  extDoors: number;
  intDoors: number;
  /** Roofing: the sloped surface including overhangs. */
  roofM2: number;
  /** Ceilings: the rooms' clear areas. */
  ceilingM2: number;
  /** Interior lining (drywall, paint): inside face of exterior walls, both faces of interior walls, ceilings. */
  liningM2: number;
  slabM3: number;
  /** Basement walls, 8 in (203 mm) poured concrete (IRC R404.1), from its floor to the ground floor. */
  basementWallM3: number;
  /** Rough cost at the US median; null for buildings that aren't finished living space. */
  costUsd: number | null;
}

/** Rooms people live in: a building with any of them is a home, whatever its siding. */
const LIVING_ROOMS = new Set(["bedroom", "bath", "kitchen", "living"]);
export const isDwelling = (plan: BuildingPlan) =>
  allRooms(plan).some((r) => LIVING_ROOMS.has(r.type));

/** Buildings priced as homes: dwellings, and everything else but greenhouses and glass-walled
 * buildings (a sunroom house is still a house). */
export function isFinishedSpace(plan: BuildingPlan): boolean {
  if (isDwelling(plan)) return true;
  return plan.materials.exterior !== "glass" && !plan.rooms.every((r) => r.type === "greenhouse");
}

/**
 * The takeoff for the whole building. More than one storey: each floor measured as above and
 * added up, with the gable infill and roof counted once, the slab under the ground floor only,
 * and the outside wall carried across each floor structure (a band FLOOR_DEPTH high all round).
 */
export function takeoff(plan: BuildingPlan): Takeoff {
  const n = storeys(plan);
  if (n === 1) return levelTakeoff(plan);
  const parts = levelPlans(plan).map(levelTakeoff);
  const ground = parts[0];
  const sum = (k: Exclude<keyof Takeoff, "costUsd" | "basementWallM3">) =>
    parts.reduce((t, x) => t + x[k], 0);
  const bandM2 = ground.perimeterM * FLOOR_DEPTH * (n - 1);
  const extra = bandM2 - (n - 1) * ground.gableM2; // each floor's own figure counted the gable
  const floorM2 = sum("floorM2");
  return {
    floorM2,
    netFloorM2: sum("netFloorM2"),
    perimeterM: ground.perimeterM,
    extWallGrossM2: sum("extWallGrossM2") + extra,
    extWallNetM2: sum("extWallNetM2") + extra,
    gableM2: ground.gableM2,
    intWallM2: sum("intWallM2"),
    windows: sum("windows"),
    windowM2: sum("windowM2"),
    extDoors: sum("extDoors"),
    intDoors: sum("intDoors"),
    roofM2: ground.roofM2,
    ceilingM2: sum("ceilingM2"),
    liningM2: sum("liningM2"),
    slabM3: ground.slabM3,
    basementWallM3: basementWallM3(plan),
    costUsd: ground.costUsd == null ? null : floorM2 * SQFT_PER_M2 * COST.usdPerSqft,
  };
}

/** 8 in walls round the outside face, from the basement floor up to the ground floor (0.18 m over the ground). */
export const BASEMENT_WALL = 0.203;
function basementWallM3(plan: BuildingPlan): number {
  if (!plan.basement) return 0;
  const out = outsideSize(plan);
  const h = plan.basement.depth + 0.18;
  return 2 * (out.w + out.d - 2 * BASEMENT_WALL) * h * BASEMENT_WALL;
}

function levelTakeoff(plan: BuildingPlan): Takeoff {
  const h = plan.wall_height;
  const walls = deriveWalls(plan);
  const out = outsideSize(plan);
  const perimeterM = 2 * (out.w + out.d);
  // Openings as the walls hold them: a door two rooms both list is one door.
  let windowM2 = 0;
  let windows = 0;
  let extDoorM2 = 0;
  let extDoors = 0;
  let intDoorM2 = 0;
  let intDoors = 0;
  for (const w of walls) {
    for (const o of w.openings) {
      const area = (o.end - o.start) * (o.head - o.sill);
      if (o.type === "window") {
        windows++;
        windowM2 += area;
      } else if (w.exterior) {
        extDoors++;
        extDoorM2 += area;
      } else {
        intDoors++;
        intDoorM2 += area;
      }
    }
  }
  const gableM2 = gableInfill(plan).reduce((t, g) => t + chainArea(g.chain), 0);
  const extWallGrossM2 = perimeterM * h + gableM2;
  const extWallNetM2 = extWallGrossM2 - windowM2 - extDoorM2;
  const int = walls.filter((w) => !w.exterior);
  const intWallM2 = int.reduce((t, w) => t + (w.solidTo - w.solidFrom), 0) * h - intDoorM2;
  // The exterior walls' inside face: the outside perimeter less the walls' thickness.
  const insidePerimeter = perimeterM - 8 * EXTERIOR_WALL;
  const extLiningM2 = insidePerimeter * h - windowM2 - extDoorM2;
  // Roofing: the main faces, and any dormers' (the main roof under a dormer stays counted).
  const roofM2 = [...roofFaces(plan), ...dormerFaces(plan).flatMap((d) => d.roofs)].reduce(
    (t, f) => t + faceArea(f),
    0,
  );
  const floorM2 = out.w * out.d;
  const netFloorM2 = plan.rooms.reduce((t, r) => t + netRoomArea(plan, r), 0);
  return {
    floorM2,
    netFloorM2,
    perimeterM,
    extWallGrossM2,
    extWallNetM2,
    gableM2,
    intWallM2,
    windows,
    windowM2,
    extDoors,
    intDoors,
    roofM2,
    ceilingM2: netFloorM2,
    liningM2: extLiningM2 + 2 * intWallM2 + netFloorM2,
    slabM3: floorM2 * SLAB_M,
    basementWallM3: basementWallM3(plan),
    costUsd: isFinishedSpace(plan) ? floorM2 * SQFT_PER_M2 * COST.usdPerSqft : null,
  };
}
