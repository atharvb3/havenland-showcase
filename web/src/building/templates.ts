import { STOCK_DOORS, type BuildingPlan, type Opening, type Room } from "./plan";

/** Starter plans for each building block; every one passes validatePlan. */

const door = (
  id: string,
  room: string,
  side: Opening["side"],
  offset: number,
  width: number = STOCK_DOORS.door[2],
): Opening => ({
  id,
  type: "door",
  room,
  side,
  offset,
  width,
  height: STOCK_DOORS.height,
  sill: 0,
});

const window_ = (
  id: string,
  room: string,
  side: Opening["side"],
  offset: number,
  width = 1.2,
  height = 1.3,
  sill = 0.9,
): Opening => ({ id, type: "window", room, side, offset, width, height, sill });

const glassDoor = (
  id: string,
  room: string,
  side: Opening["side"],
  offset: number,
  width: number = STOCK_DOORS.glass_door[1],
): Opening => ({
  id,
  type: "glass_door",
  room,
  side,
  offset,
  width,
  height: STOCK_DOORS.height,
  sill: 0,
});

const room = (
  id: string,
  name: string,
  type: Room["type"],
  x: number,
  y: number,
  w: number,
  d: number,
): Room => ({
  id,
  name,
  type,
  x,
  y,
  w,
  d,
});

/** 8 x 6 m one-bedroom cabin (48 m²). South is the front. */
export function cabinPlan(): BuildingPlan {
  return {
    version: 1,
    name: "One-bedroom cabin",
    width: 8,
    depth: 6,
    wall_height: 2.7,
    rooms: [
      room("living", "Living + kitchen", "living", 0, 0, 5, 6),
      room("bed", "Bedroom", "bedroom", 5, 0, 3, 3.6),
      room("bath", "Bath", "bath", 5, 3.6, 3, 2.4),
    ],
    openings: [
      glassDoor("front", "living", "s", 1.6),
      window_("lw", "living", "w", 1.5, 1.6),
      window_("ln", "living", "n", 1.4, 2.0),
      door("d-bed", "living", "e", 1.2),
      door("d-bath", "living", "e", 4.6, STOCK_DOORS.door[1]),
      window_("bn", "bed", "n", 0.9, 1.2),
      window_("be", "bed", "e", 1.2, 1.2),
      window_("ba", "bath", "e", 0.8, 0.8, 0.6, 1.5),
    ],
    roof: { type: "gable", pitch_deg: 30, ridge: "x", overhang: 0.5 },
    materials: {
      exterior: "cedar_siding",
      roof: "standing_seam",
      floor: "oak_floor",
      trim: "black_planks",
    },
  };
}

/** 12 x 8 m commons hall with kitchen and washroom (96 m²). */
export function commonsPlan(): BuildingPlan {
  return {
    version: 1,
    name: "Commons hall",
    width: 12,
    depth: 8,
    wall_height: 3.2,
    rooms: [
      room("hall", "Hall", "commons", 0, 0, 8, 8),
      room("kitchen", "Kitchen", "kitchen", 8, 0, 4, 5),
      room("wash", "Washroom", "bath", 8, 5, 4, 3),
    ],
    openings: [
      glassDoor("front", "hall", "s", 3),
      window_("hs1", "hall", "s", 0.6, 1.8, 1.6),
      window_("hs2", "hall", "s", 5.6, 1.8, 1.6),
      window_("hw", "hall", "w", 2.5, 3.0, 1.6),
      window_("hn1", "hall", "n", 1.0, 2.0, 1.6),
      window_("hn2", "hall", "n", 5.0, 2.0, 1.6),
      door("d-kit", "hall", "e", 2.0),
      door("d-wash", "hall", "e", 6.0),
      window_("kn", "kitchen", "n", 1.2, 1.6, 1.1, 1.1),
      window_("ke", "kitchen", "e", 1.5, 1.6),
      door("k-out", "kitchen", "e", 3.6),
      window_("we", "wash", "e", 1.0, 1.0, 0.6, 1.6),
    ],
    roof: { type: "gable", pitch_deg: 28, ridge: "x", overhang: 0.6 },
    materials: {
      exterior: "weathered_siding",
      roof: "standing_seam",
      floor: "plank_floor",
      trim: "black_planks",
    },
  };
}

/** A 24′ × 24′ two-car garage (7.3 m square): a 16′ × 7′ overhead door, a side door, a window. */
export function garagePlan(): BuildingPlan {
  const side = 7.315;
  return {
    version: 1,
    name: "Garage",
    width: side,
    depth: side,
    wall_height: 2.75,
    rooms: [room("bay", "Garage", "garage", 0, 0, side, side)],
    openings: [
      {
        id: "gd",
        type: "garage_door",
        room: "bay",
        side: "s",
        offset: (side - STOCK_DOORS.garage_door[2]) / 2,
        width: STOCK_DOORS.garage_door[2],
        height: STOCK_DOORS.garageHeight,
        sill: 0,
      },
      door("side", "bay", "e", 1.2),
      window_("w", "bay", "w", 3.0, 1.2, 1.0, 1.2),
    ],
    roof: { type: "gable", pitch_deg: 25, ridge: "x", overhang: 0.3 },
    materials: {
      exterior: "cedar_siding",
      roof: "standing_seam",
      floor: "oak_floor",
      trim: "black_planks",
    },
  };
}

/** 8 x 6 m workshop with a store room (48 m²). */
export function workshopPlan(): BuildingPlan {
  return {
    version: 1,
    name: "Workshop",
    width: 8,
    depth: 6,
    wall_height: 3.4,
    rooms: [
      room("shop", "Workshop", "workshop", 0, 0, 6, 6),
      room("store", "Store", "storage", 6, 0, 2, 6),
    ],
    openings: [
      {
        id: "roll",
        type: "garage_door",
        room: "shop",
        side: "s",
        offset: 1.0,
        width: 3.0,
        height: 2.8,
        sill: 0,
      },
      door("side", "shop", "w", 2.5),
      window_("sn1", "shop", "n", 0.8, 1.8, 1.0, 1.4),
      window_("sn2", "shop", "n", 3.4, 1.8, 1.0, 1.4),
      door("d-store", "shop", "e", 2.5),
    ],
    roof: { type: "shed", pitch_deg: 10, ridge: "x", overhang: 0.4 },
    materials: {
      exterior: "corrugated_metal",
      roof: "standing_seam",
      floor: "concrete_floor",
      trim: "black_planks",
    },
  };
}

/** 8 x 4 m greenhouse: glass walls and roof. */
export function greenhousePlan(): BuildingPlan {
  return {
    version: 1,
    name: "Greenhouse",
    width: 8,
    depth: 4,
    wall_height: 2.4,
    rooms: [room("grow", "Growing room", "greenhouse", 0, 0, 8, 4)],
    openings: [door("door", "grow", "e", 1.55)],
    roof: { type: "gable", pitch_deg: 32, ridge: "x", overhang: 0.1 },
    materials: { exterior: "glass", roof: "glass", floor: "concrete_floor", trim: "white_planks" },
  };
}

/** 10 x 8 m two-bedroom house (80 m²), the starting point for custom designs. */
export function housePlan(): BuildingPlan {
  return {
    version: 1,
    name: "Two-bedroom house",
    width: 10,
    depth: 8,
    wall_height: 2.7,
    rooms: [
      room("living", "Living", "living", 0, 3.5, 6, 4.5),
      room("kitchen", "Kitchen + dining", "kitchen", 0, 0, 4, 3.5),
      room("hall", "Hall", "hall", 4, 0, 2, 3.5),
      room("bed1", "Bedroom 1", "bedroom", 6, 4, 4, 4),
      room("bed2", "Bedroom 2", "bedroom", 6, 0, 4, 2.5),
      room("bath", "Bath", "bath", 6, 2.5, 4, 1.5),
    ],
    openings: [
      glassDoor("front", "living", "s", 2.0),
      window_("lw", "living", "w", 1.4, 1.6),
      window_("kn", "kitchen", "n", 1.0, 1.8, 1.1, 1.1),
      window_("kw", "kitchen", "w", 1.0, 1.2),
      door("k-l", "kitchen", "s", 1.2, 1.2),
      door("h-l", "hall", "s", 0.5),
      door("h-b2", "hall", "e", 0.6, STOCK_DOORS.door[1]),
      door("h-bath", "hall", "e", 2.6, STOCK_DOORS.door[0]), // 2′-6″: the shared wall is 1 m
      door("l-b1", "living", "e", 1.2),
      window_("b1s", "bed1", "s", 1.4, 1.4),
      window_("b1e", "bed1", "e", 1.2, 1.4),
      window_("b2n", "bed2", "n", 1.4, 1.4),
      window_("b2e", "bed2", "e", 0.6, 1.2),
      window_("bte", "bath", "e", 0.4, 0.7, 0.6, 1.5),
    ],
    roof: { type: "hip", pitch_deg: 26, ridge: "x", overhang: 0.5 },
    materials: { exterior: "stucco", roof: "slate", floor: "oak_floor", trim: "black_planks" },
  };
}

export const TEMPLATES = {
  cabin: cabinPlan,
  commons: commonsPlan,
  workshop: workshopPlan,
  greenhouse: greenhousePlan,
  house: housePlan,
  garage: garagePlan,
} as const;

export type BuildingKind = keyof typeof TEMPLATES;
export const isBuildingKind = (t: string): t is BuildingKind => t in TEMPLATES;
