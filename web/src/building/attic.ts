import { EXTERIOR_WALL, type BuildingPlan } from "./plan";
import { dormerFaces } from "./roof";

/**
 * Room under the roof: how much attic floor has standing headroom, for a loft or attic rooms.
 * The roof line crosses the top floor's wall height at the walls' outer faces (as roof.ts and
 * the 3D model draw it), so headroom over the attic floor (taken at the top plate) grows
 * tan(pitch) per metre in from the eaves. IRC R305.1.1: a room with a sloped ceiling needs at
 * least half its floor at 7 ft, and floor under 5 ft doesn't count. Rafter and floor depths
 * aren't taken off, so it reads a little generous.
 */

export const HEADROOM = { full: 2.134, low: 1.524 } as const;

export interface Attic {
  /** Attic floor inside the walls, m², and the parts with 7 ft and 5 ft of headroom. */
  floorM2: number;
  fullM2: number;
  lowM2: number;
  /** The peak headroom, m. */
  peakM: number;
  /** A habitable loft: half of the 5 ft floor at 7 ft (IRC R305.1.1). */
  habitable: boolean;
  /** Of fullM2 and lowM2, what the dormers add (floor beyond the plain roof's bands), m². */
  dormerM2: number;
}

export function attic(plan: BuildingPlan): Attic {
  const { type, pitch_deg, ridge } = plan.roof;
  const t = EXTERIOR_WALL;
  // Inside the walls. Plan sizes are to the wall centres, so the outer face (where the roof
  // line crosses the plate) is a whole wall thickness out from the inside face.
  const along = (ridge === "x" ? plan.width : plan.depth) - t;
  const across = (ridge === "x" ? plan.depth : plan.width) - t;
  const tan = Math.tan((Math.max(0, pitch_deg) * Math.PI) / 180);
  const floor = along * across;
  if (type === "flat" || tan <= 0) return { floorM2: floor, fullM2: 0, lowM2: 0, peakM: 0, habitable: false, dormerM2: 0 };
  // How far in from an eave's inside face the headroom reaches h: h / tan less the wall.
  const inset = (h: number) => Math.max(0, h / tan - t);
  const band = (h: number) => {
    const a = inset(h);
    if (type === "gable") return Math.max(0, across - 2 * a) * along;
    if (type === "shed") return Math.max(0, across - a) * along;
    return Math.max(0, across - 2 * a) * Math.max(0, along - 2 * a); // hip
  };
  const peak = (type === "shed" ? across + t : across / 2 + t) * tan;
  // A dormer with a front of 7 ft or more gives full headroom out to the wall under its floor
  // area, beyond the plain roof's 7 ft band (counted once, so the band's share is taken off).
  const bandEdge = Math.max(0, inset(HEADROOM.full));
  const lowEdge = Math.max(0, inset(HEADROOM.low));
  let dormerFull = 0;
  let dormerLow = 0;
  for (const d of dormerFaces(plan)) {
    const width = d.floorM2 / Math.max(1e-9, d.depthM - t);
    if (!(width > 0)) continue;
    dormerFull += width * Math.min(bandEdge, Math.max(0, d.depthM - t));
    dormerLow += width * Math.min(lowEdge, Math.max(0, d.depthM - t));
  }
  const full = band(HEADROOM.full) + dormerFull;
  const low = band(HEADROOM.low) + dormerLow;
  return { floorM2: floor, fullM2: full, lowM2: low, peakM: peak, habitable: low > 0 && full >= low / 2, dormerM2: dormerFull };
} // prettier-ignore

/** The least pitch (5° steps, up to 60°) that gives a habitable loft of at least `m2` at 5 ft. */
export function pitchForLoft(plan: BuildingPlan, m2: number): number | null {
  for (let p = 5; p <= 60; p += 5) {
    const a = attic({ ...plan, roof: { ...plan.roof, pitch_deg: p } });
    if (a.habitable && a.lowM2 >= m2) return p;
  }
  return null;
}
