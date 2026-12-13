/** Real-world sizes shared by the 3D props and the systems maths (metres). */

/** The water tank prop: a corrugated steel cylinder. */
export const TANK_RADIUS_M = 1.5;
export const TANK_HEIGHT_M = 2.5;

/** Its gross volume in litres: π r² h (≈ 17,671 L). */
export const TANK_LITRES = Math.PI * TANK_RADIUS_M ** 2 * TANK_HEIGHT_M * 1000;

const FT = 0.3048;
const GAL = 3.785411784; // litres per US gallon

/** The barn block: a 40 × 30 ft pole barn, 14 ft to the eaves, a 4:12 gable roof. */
export const BARN = {
  width: 40 * FT,
  depth: 30 * FT,
  eave: 14 * FT,
  pitch: 4 / 12,
  overhang: 1 * FT,
};

/** The garden block: six 4 × 16 ft raised beds in two rows, with 3 ft paths. */
export const GARDEN = { beds: 6, bedWidth: 4 * FT, bedLength: 16 * FT, path: 3 * FT, rows: 2 };
/** The beds' growing area, m². */
export const GARDEN_BED_M2 = GARDEN.beds * GARDEN.bedWidth * GARDEN.bedLength;

/** The cistern block: a buried 10,000 US gal precast concrete cistern, its lid at grade. */
export const CISTERN_LITRES = 10_000 * GAL;
export const CISTERN = { width: 8 * FT, length: 16 * FT };

/** The driveway block: one 20 m segment of 12 ft gravel; place several end to end. */
export const DRIVEWAY = { length: 20, width: 12 * FT };

/** The garden block's plot: its beds with paths between and round them. */
export const GARDEN_PLOT = {
  width:
    (GARDEN.beds / GARDEN.rows) * GARDEN.bedWidth + (GARDEN.beds / GARDEN.rows + 1) * GARDEN.path,
  depth: GARDEN.rows * GARDEN.bedLength + (GARDEN.rows + 1) * GARDEN.path,
};

/**
 * The plan-view rectangle (half-width along the block's x, half-depth along its z, metres) of
 * the homestead blocks drawn as footprints on the site plan and in the DXF; null for others.
 */
export function homesteadFootprint(type: string): { halfW: number; halfD: number } | null {
  if (type === "barn") return { halfW: BARN.width / 2, halfD: BARN.depth / 2 };
  if (type === "garden") return { halfW: GARDEN_PLOT.width / 2, halfD: GARDEN_PLOT.depth / 2 };
  if (type === "cistern") return { halfW: CISTERN.width / 2, halfD: CISTERN.length / 2 };
  if (type === "driveway") return { halfW: DRIVEWAY.width / 2, halfD: DRIVEWAY.length / 2 };
  return null;
}

/** What the site plan and the DXF call them. */
export const HOMESTEAD_LABEL: Record<string, string> = {
  barn: "Barn",
  garden: "Garden beds",
  cistern: "Cistern (buried)",
  driveway: "Driveway",
};
