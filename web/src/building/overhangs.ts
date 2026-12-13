import {
  floorName,
  isExterior,
  levelPlans,
  sideSegment,
  type BuildingPlan,
  type Side,
} from "./plan";

/**
 * Passive solar: how the roof's eave shades the windows on the sunny side. At noon on the
 * summer solstice the sun is high and an overhang of the right depth shades the whole window;
 * at noon on the winter solstice it's low and the same overhang lets the sun in. For each
 * window on a wall facing within 45° of the equator, from the site's latitude and the
 * building's turn:
 *
 * - how much of the window the drawn eave shades at midsummer noon and leaves in sun at
 *   midwinter noon, and
 * - the overhang depth that would shade it fully in summer, and the deepest that still lets
 *   the whole window have winter sun.
 *
 * The sun's noon altitude is 90° less the latitude, plus or minus the tilt (23.44°). On a wall
 * turned γ from the equator, the shadow falls at the profile angle: tan p = tan alt / cos γ.
 * Only the top floor's windows sit under the eave; lower ones are measured for an awning at
 * the top of their wall.
 */

export const TILT_DEG = 23.44;

export interface WindowSun {
  id: string;
  room: string;
  storey: string;
  /** Which way the wall faces, degrees clockwise from north. */
  facingDeg: number;
  /** From the window's head up to where the overhang's edge is, m. */
  gapM: number;
  /** The overhang drawn over it (0 when none: a gable end, a lower floor), m. */
  overhangM: number;
  summerShaded: number;
  winterSunlit: number;
  /** Overhang for full shade at midsummer noon, and the most that keeps full midwinter sun. */
  needM: number;
  maxM: number;
  /** A gable end or a lower floor: the eave isn't over this window. */
  underEave: boolean;
  /** Share of the window in sun at noon on the 21st of each month, January first. */
  monthlySunlit: number[];
  /** Glass area, m². */
  areaM2: number;
}

/** Day of the year of each month's 21st (a non-leap year). */
const DAY_21 = [21, 52, 80, 111, 141, 172, 202, 233, 264, 294, 325, 355];
/** The sun's declination on a day of the year (Cooper 1969), degrees. */
export const declination = (day: number) => TILT_DEG * Math.sin((2 * Math.PI * (284 + day)) / 365);

export interface OverhangReport {
  summerAltDeg: number;
  winterAltDeg: number;
  windows: WindowSun[];
}

const NORMAL: Record<Side, [number, number]> = { n: [0, -1], s: [0, 1], e: [1, 0], w: [-1, 0] };
const rad = (d: number) => (d * Math.PI) / 180;
const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

/** The sides with an eave: a gable's long sides, a shed's low side, all round for hip or flat. */
function eaveSides(plan: BuildingPlan): Side[] {
  const { type, ridge } = plan.roof;
  if (type === "gable") return ridge === "x" ? ["n", "s"] : ["e", "w"];
  if (type === "shed") return ridge === "x" ? ["s"] : ["e"];
  return ["n", "s", "e", "w"];
}

/** Null where there's no sun worth shading for (the polar circles, the tropics). */
export function overhangs(plan: BuildingPlan, rotY: number, lat: number): OverhangReport | null {
  const a = Math.abs(lat);
  const summerAlt = 90 - a + TILT_DEG;
  const winterAlt = 90 - a - TILT_DEG;
  // In the tropics the summer noon sun is overhead or behind; near the poles there's none in winter.
  if (summerAlt >= 90 || winterAlt <= 0) return null;
  const towardEquator = lat >= 0 ? 180 : 0;
  const c = Math.cos(rotY);
  const s = Math.sin(rotY);
  const eaves = new Set(eaveSides(plan));
  const levels = levelPlans(plan);
  const top = levels.length - 1;
  const o = plan.roof.overhang;
  const drop = plan.roof.type === "flat" ? 0 : o * Math.tan(rad(plan.roof.pitch_deg));
  const windows: WindowSun[] = [];
  levels.forEach((v, k) => {
    for (const op of v.openings) {
      if (op.type === "door") continue;
      const room = v.rooms.find((r) => r.id === op.room);
      if (!room || !isExterior(v, sideSegment(room, op.side))) continue;
      // The wall's outward normal in the land frame (x east, z south), then its bearing.
      const [nu, nv] = NORMAL[op.side];
      const east = nu * c + nv * s;
      const south = -nu * s + nv * c;
      const facing = ((Math.atan2(east, -south) * 180) / Math.PI + 360) % 360;
      let gamma = Math.abs(facing - towardEquator) % 360;
      if (gamma > 180) gamma = 360 - gamma;
      if (gamma > 45) continue;
      const underEave = k === top && eaves.has(op.side);
      const overhang = underEave ? o : 0;
      const head = op.sill + op.height;
      const gap = Math.max(0, plan.wall_height - (underEave ? drop : 0) - head);
      const tanS = Math.tan(rad(summerAlt)) / Math.cos(rad(gamma));
      const tanW = Math.tan(rad(winterAlt)) / Math.cos(rad(gamma));
      // Each month's noon: the sun stands 90° less the latitude's distance from the declination.
      const monthlySunlit = DAY_21.map((day) => {
        const alt = 90 - Math.abs(lat - declination(day));
        const tanP = Math.tan(rad(Math.min(alt, 89.9))) / Math.cos(rad(gamma));
        return 1 - clamp01((overhang * tanP - gap) / op.height);
      });
      windows.push({
        id: op.id,
        room: room.name,
        storey: floorName(k),
        facingDeg: facing,
        gapM: gap,
        overhangM: overhang,
        summerShaded: clamp01((overhang * tanS - gap) / op.height),
        winterSunlit: 1 - clamp01((overhang * tanW - gap) / op.height),
        needM: (gap + op.height) / tanS,
        maxM: gap / tanW,
        underEave,
        monthlySunlit,
        areaM2: op.width * op.height,
      });
    }
  });
  return { summerAltDeg: summerAlt, winterAltDeg: winterAlt, windows };
}

/** Every outside window and glass door: which way it faces, and the eave over it. */
export interface Glazing {
  id: string;
  room: string;
  roomId: string;
  storey: number;
  facingDeg: number;
  overhangM: number;
  gapM: number;
  widthM: number;
  heightM: number;
}

export function glazing(plan: BuildingPlan, rotY: number): Glazing[] {
  const c = Math.cos(rotY);
  const s = Math.sin(rotY);
  const eaves = new Set(eaveSides(plan));
  const levels = levelPlans(plan);
  const top = levels.length - 1;
  const o = plan.roof.overhang;
  const drop = plan.roof.type === "flat" ? 0 : o * Math.tan(rad(plan.roof.pitch_deg));
  return levels.flatMap((v, k) =>
    v.openings.flatMap((op) => {
      if (op.type !== "window" && op.type !== "glass_door") return [];
      const room = v.rooms.find((r) => r.id === op.room);
      if (!room || !isExterior(v, sideSegment(room, op.side))) return [];
      const [nu, nv] = NORMAL[op.side];
      const east = nu * c + nv * s;
      const south = -nu * s + nv * c;
      const underEave = k === top && eaves.has(op.side);
      return [
        {
          id: op.id,
          room: room.name,
          roomId: room.id,
          storey: k,
          facingDeg: ((Math.atan2(east, -south) * 180) / Math.PI + 360) % 360,
          overhangM: underEave ? o : 0,
          gapM: Math.max(0, plan.wall_height - (underEave ? drop : 0) - (op.sill + op.height)),
          widthM: op.width,
          heightM: op.height,
        },
      ];
    }),
  );
}
