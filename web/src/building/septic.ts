/**
 * The septic block's layout, in its own frame (metres, front +z): the tank at the origin and
 * a conventional trench drain field behind it. The field's size is nominal for a 3-bedroom
 * home; the real one is sized from a percolation test.
 */
export const SEPTIC = {
  tank: { width: 2.4, depth: 1.4 },
  field: { centerZ: -12, halfW: 4.5, halfD: 9, trenches: 4, trenchWidth: 0.9 },
} as const;

/** Where a septic block's tank and field sit on the land. */
export function septicParts(x: number, z: number, rotY: number) {
  const c = Math.cos(rotY);
  const s = Math.sin(rotY);
  const fz = SEPTIC.field.centerZ;
  return {
    tank: { x, z, halfW: SEPTIC.tank.width / 2, halfD: SEPTIC.tank.depth / 2, rotY },
    // The block's local (0, fz) turned the same way blocks are (three.js rotation about y).
    field: {
      x: x + fz * s,
      z: z + fz * c,
      halfW: SEPTIC.field.halfW,
      halfD: SEPTIC.field.halfD,
      rotY,
    },
  };
}
