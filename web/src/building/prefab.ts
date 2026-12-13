import type { BuildingPlan } from "./plan";
import { STOCK_DOORS } from "./plan";
import { cabinPlan } from "./templates";

const FT = 0.3048;

/**
 * Factory-built homes to fit on a lot: common sizes as starting points, each to be changed to
 * the model's own dimensions (a dealer's spec sheet gives them). Sizes are the box set on the
 * pad, without hitch, porch or steps.
 */
export interface Prefab {
  id: string;
  label: string;
  /** Width and length in feet, as dealers quote them. */
  wFt: number;
  lFt: number;
  /** HUD-code manufactured home: some districts limit or forbid them. */
  manufactured: boolean;
  /** Single-wide (one transportable section). */
  singleWide: boolean;
  note: string;
}

export const PREFABS: Prefab[] = [
  {
    id: "single",
    label: "Single-wide manufactured",
    wFt: 16,
    lFt: 76,
    manufactured: true,
    singleWide: true,
    note: "One section, delivered on its own chassis.",
  },
  {
    id: "double",
    label: "Double-wide manufactured",
    wFt: 28,
    lFt: 60,
    manufactured: true,
    singleWide: false,
    note: "Two sections, each hauled separately and joined on the pad.",
  },
  {
    id: "modular",
    label: "Modular (two modules)",
    wFt: 30,
    lFt: 52,
    manufactured: false,
    singleWide: false,
    note: "Built to the state's building code (not HUD), set on a foundation by crane.",
  },
  {
    id: "tiny",
    label: "Tiny house on wheels",
    wFt: 8.5,
    lFt: 24,
    manufactured: false,
    singleWide: false,
    note: "8.5 ft is the widest a trailer can travel without an oversize permit.",
  },
  {
    id: "container",
    label: "40 ft container home",
    wFt: 8,
    lFt: 40,
    manufactured: false,
    singleWide: false,
    note: "An ISO 40 ft container is 8 ft wide and 40 ft long.",
  },
];

export const prefabById = (id: string): Prefab => PREFABS.find((p) => p.id === id) ?? PREFABS[0];

/** Half-width (the long side, x) and half-depth in metres, for the siting map. */
export function prefabHalf(p: Pick<Prefab, "wFt" | "lFt">): { halfW: number; halfD: number } {
  const long = Math.max(p.wFt, p.lFt) * FT;
  const short = Math.min(p.wFt, p.lFt) * FT;
  return { halfW: long / 2, halfD: short / 2 };
}

/** The prefab as a one-room building plan to place on the layout (edit it in the designer). */
export function prefabPlan(p: Prefab): BuildingPlan {
  const { halfW, halfD } = prefabHalf(p);
  const w = Math.round(halfW * 2 * 100) / 100;
  const d = Math.round(halfD * 2 * 100) / 100;
  const doorW = STOCK_DOORS.door[2];
  // The cabin template's roof and materials; the box and its one door are the prefab's.
  return {
    ...cabinPlan(),
    name: `${p.label} (${p.wFt} × ${p.lFt} ft)`,
    width: w,
    depth: d,
    wall_height: 2.4,
    roof: { type: "gable", pitch_deg: 15, ridge: "x", overhang: 0.3 },
    rooms: [{ id: "main", name: "Home", type: "living", x: 0, y: 0, w, d }],
    openings: [
      {
        id: "door",
        type: "door",
        room: "main",
        side: "s",
        offset: Math.max(0.3, w / 2 - doorW / 2),
        width: doorW,
        height: STOCK_DOORS.height,
        sill: 0,
      },
    ],
    floors: [],
    basement: null,
    furniture: null,
  };
}

/**
 * What the zoning district's own name says about factory-built homes, quoted; null when the
 * name says nothing about them (which isn't a yes: the ordinance decides).
 */
export function zoningSays(districtName: string | null, p: Prefab): string | null {
  if (!districtName) return null;
  const name = districtName.toLowerCase();
  if (/site[- ]built (structures )?only|limited to site[- ]built/.test(name)) {
    return `The district (${districtName}) allows site-built homes only: a factory-built home isn't allowed.`;
  }
  if (p.singleWide && /no single[- ]wide/.test(name)) {
    return `The district (${districtName}) doesn't allow single-wide manufactured homes.`;
  }
  if (p.manufactured && /manufactured/.test(name)) {
    return `The district (${districtName}) names manufactured homes among its uses: check the ordinance for its conditions.`;
  }
  return null;
}
