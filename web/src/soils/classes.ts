import type { SoilUnit, SoilUse } from "../api/types";

/**
 * How the soil map is coloured: by one of NRCS's use ratings (septic fields, a house, a road,
 * ground-mounted solar), by drainage class, or by farmland class. Every class shown is the
 * survey's own wording; a unit with no value is "Not rated", never guessed.
 */

export type SoilTheme = SoilUse | "drainage" | "farmland";

export const THEMES: { id: SoilTheme; label: string; hint: string }[] = [
  {
    id: "septic",
    label: "Septic fields",
    hint: "NRCS: ENG - Septic Tank Absorption Fields. A very limited soil can still take an engineered system.",
  },
  {
    id: "dwelling",
    label: "House (no basement)",
    hint: "NRCS: ENG - Dwellings W/O Basements (footings, shrink-swell, slope, flooding).",
  },
  {
    id: "road",
    label: "Gravel road",
    hint: "NRCS: ENG - Unpaved Local Roads and Streets.",
  },
  {
    id: "solar",
    label: "Ground solar",
    hint: "NRCS: ENG - Ground-based Solar Arrays, Soil-based Anchor Systems.",
  },
  {
    id: "pond",
    label: "Pond floor",
    hint: "NRCS: WMS - Pond Reservoir Area (seepage through the floor: a limited soil may need a liner).",
  },
  {
    id: "embankment",
    label: "Dam fill",
    hint: "NRCS: WMS - Embankments, Dikes, and Levees (the soil as fill for a dam).",
  },
  { id: "drainage", label: "Drainage", hint: "The main component's natural drainage class." },
  { id: "farmland", label: "Farmland", hint: "The map unit's farmland classification." },
];

export interface SoilClass {
  label: string;
  color: string;
  /** Sort order in the legend: best first. */
  rank: number;
}

const NOT_RATED: SoilClass = { label: "Not rated", color: "#a3a3a3", rank: 99 };

const RATINGS: Record<string, SoilClass> = {
  "not limited": { label: "Not limited", color: "#2f8f5b", rank: 0 },
  "somewhat limited": { label: "Somewhat limited", color: "#e2a93b", rank: 1 },
  "very limited": { label: "Very limited", color: "#c4513c", rank: 2 },
};

const DRAINAGE: Record<string, SoilClass> = {
  "excessively drained": { label: "Excessively drained", color: "#d9b77e", rank: 0 },
  "somewhat excessively drained": {
    label: "Somewhat excessively drained",
    color: "#c9c06a",
    rank: 1,
  },
  "well drained": { label: "Well drained", color: "#4f9a62", rank: 2 },
  "moderately well drained": { label: "Moderately well drained", color: "#7fb98a", rank: 3 },
  "somewhat poorly drained": { label: "Somewhat poorly drained", color: "#e2a93b", rank: 4 },
  "poorly drained": { label: "Poorly drained", color: "#d0743c", rank: 5 },
  "very poorly drained": { label: "Very poorly drained", color: "#4a78b5", rank: 6 },
};

function farmland(text: string): SoilClass {
  const t = text.toLowerCase();
  if (t === "all areas are prime farmland")
    return { label: "Prime farmland", color: "#2f7d4f", rank: 0 };
  if (t.startsWith("prime farmland if"))
    return { label: "Prime farmland if…", color: "#7fb98a", rank: 1 };
  if (t.includes("statewide importance"))
    return { label: "Farmland of statewide importance", color: "#c9c06a", rank: 2 };
  if (t.includes("local importance") || t.includes("unique"))
    return { label: "Farmland of local or unique importance", color: "#e2a93b", rank: 3 };
  if (t === "not prime farmland") return { label: "Not prime farmland", color: "#b9ada0", rank: 4 };
  return { label: text, color: "#8c8c8c", rank: 5 };
}

/** The class a map unit falls in under a theme. */
export function soilClass(unit: SoilUnit, theme: SoilTheme): SoilClass {
  if (theme === "drainage") {
    return (unit.drainage && DRAINAGE[unit.drainage.toLowerCase()]) || NOT_RATED;
  }
  if (theme === "farmland") return unit.farmland_class ? farmland(unit.farmland_class) : NOT_RATED;
  const rating = unit.ratings[theme]?.rating;
  return (rating && RATINGS[rating.toLowerCase()]) || NOT_RATED;
}

export interface LegendRow extends SoilClass {
  /** Share of the parcel in this class, when a parcel is drawn and the survey covers it. */
  parcelPct: number | null;
}

/** The classes on the map, best first, with each one's share of the parcel. */
export function legend(units: SoilUnit[], theme: SoilTheme): LegendRow[] {
  const rows = new Map<string, LegendRow>();
  for (const u of units) {
    const c = soilClass(u, theme);
    const row = rows.get(c.label) ?? { ...c, parcelPct: null };
    if (u.parcel_pct != null) row.parcelPct = (row.parcelPct ?? 0) + u.parcel_pct;
    rows.set(c.label, row);
  }
  return [...rows.values()]
    .map((r) => ({
      ...r,
      parcelPct: r.parcelPct == null ? null : Math.round(r.parcelPct * 10) / 10,
    }))
    .sort((a, b) => a.rank - b.rank);
}
