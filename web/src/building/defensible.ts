/**
 * Defensible space around buildings, in the zones CAL FIRE and NFPA's Firewise program use,
 * measured out from the building's walls:
 * - Zone 0, 0-5 ft (1.5 m): ember-resistant, nothing that burns against the walls;
 * - Zone 1, 5-30 ft (9.1 m): lean, clean and green, trees spaced and limbed up;
 * - Zone 2, 30-100 ft (30.5 m): fuels reduced, tree crowns spaced apart.
 * Trees are the canopy height map's crowns, counted in the innermost zone their crown reaches.
 */

export const ZONES = [
  {
    id: 0,
    label: "Zone 0",
    range: "0–5 ft",
    outerM: 1.524,
    color: "#e0483e",
    advice: "nothing that burns against the walls",
  },
  {
    id: 1,
    label: "Zone 1",
    range: "5–30 ft",
    outerM: 9.144,
    // Magenta and violet, not orange and yellow: the parcel line is amber (#e0a548) in 3D, on
    // the map and in the report, and the zones must read apart from it. Each passes 3:1
    // against the report's white and the 3D keys' dark panel (see defensible.test.ts).
    color: "#e05ad6",
    advice: "trees spaced and limbed up, no dead fuel",
  },
  {
    id: 2,
    label: "Zone 2",
    range: "30–100 ft",
    outerM: 30.48,
    color: "#8f6cf0",
    advice: "fewer, spaced tree crowns",
  },
] as const;

/** A building footprint on the land: centre, half-sizes and turn (radians about y). */
export interface Footprint {
  x: number;
  z: number;
  halfW: number;
  halfD: number;
  rotY: number;
}

/** Distance from a point to the footprint's edge (0 inside it). */
export function distanceTo(f: Footprint, x: number, z: number): number {
  const dx = x - f.x;
  const dz = z - f.z;
  const c = Math.cos(f.rotY);
  const s = Math.sin(f.rotY);
  const u = dx * c - dz * s; // into the building's own axes
  const v = dx * s + dz * c;
  return Math.hypot(Math.max(0, Math.abs(u) - f.halfW), Math.max(0, Math.abs(v) - f.halfD));
}

/** The outline at distance d from the footprint: straight sides and rounded corners. */
export function zoneOutline(f: Footprint, d: number, arcSteps = 8): [number, number][] {
  const c = Math.cos(f.rotY);
  const s = Math.sin(f.rotY);
  const out: [number, number][] = [];
  // Corners in the building's axes, each with the start angle of its quarter arc.
  const corners: [number, number, number][] = [
    [f.halfW, f.halfD, 0],
    [-f.halfW, f.halfD, Math.PI / 2],
    [-f.halfW, -f.halfD, Math.PI],
    [f.halfW, -f.halfD, (3 * Math.PI) / 2],
  ];
  for (const [cu, cv, a0] of corners) {
    for (let k = 0; k <= arcSteps; k++) {
      const a = a0 + (k / arcSteps) * (Math.PI / 2);
      const u = cu + d * Math.cos(a);
      const v = cv + d * Math.sin(a);
      // Back from the building's axes to the land frame (inverse of distanceTo's turn).
      out.push([f.x + u * c + v * s, f.z - u * s + v * c]);
    }
  }
  return out;
}

/**
 * Would the tree be cleared to build? The 3D view hides trees whose trunk stands within the
 * footprint grown by 1 m and half the crown (scene/trees.ts setClearings); they aren't counted.
 */
export function cleared(b: Footprint, x: number, z: number, crown: number): boolean {
  const dx = x - b.x;
  const dz = z - b.z;
  const c = Math.cos(b.rotY);
  const s = Math.sin(b.rotY);
  const grow = 1 + crown / 2;
  return Math.abs(dx * c - dz * s) < b.halfW + grow && Math.abs(dx * s + dz * c) < b.halfD + grow;
}

/**
 * Trees ([east, south, height, crown radius]) in each zone around any of the buildings: a tree
 * counts in the innermost zone its crown's edge reaches, measured to its nearest building.
 * Trees cleared for a building are left out.
 */
export function treesByZone(
  trees: [number, number, number, number][],
  buildings: Footprint[],
): number[] {
  const counts = ZONES.map(() => 0);
  if (!buildings.length) return counts;
  for (const [x, z, , crown] of trees) {
    if (buildings.some((b) => cleared(b, x, z, crown))) continue;
    const d = Math.min(...buildings.map((b) => distanceTo(b, x, z))) - crown;
    const zone = ZONES.findIndex((zn) => d <= zn.outerM);
    if (zone >= 0) counts[zone]++;
  }
  return counts;
}

/** The trees still standing once each building's footprint is cleared. */
export function standingTrees<T extends [number, number, number, number]>(
  trees: T[],
  buildings: Footprint[],
): T[] {
  return trees.filter(([x, z, , crown]) => !buildings.some((b) => cleared(b, x, z, crown)));
}
