import type { Rainfall } from "../api/types";

/**
 * Stormwater from a layout's hard surfaces, for a design storm from NOAA Atlas 14: the rain
 * that falls on roofs and paving in that storm, all of it taken as running off (an upper bound:
 * roofs and paving shed nearly everything), and the rain garden or basin that holds it at a
 * chosen ponding depth. Which storm and how much must be held are the county's to say; the law
 * layer will bring them. For now the person picks.
 */

/** The storm's depth, mm, for an ARI (years) and duration (minutes); null if not in the table. */
export function stormDepthMm(r: Rainfall | null, ari: number, minutes = 1440): number | null {
  if (!r || r.status !== "ok") return null;
  const i = r.aris.indexOf(ari);
  const d = r.durations.find((x) => x.minutes === minutes);
  return i >= 0 && d ? d.depths_mm[i] : null;
}

export interface Stormwater {
  /** Area shedding water, m². */
  areaM2: number;
  depthMm: number;
  /** Runoff in the storm, m³. */
  runoffM3: number;
  /** A rain garden holding it all at the ponding depth, m². */
  gardenM2: number;
  pondingM: number;
}

export function stormwater(areaM2: number, depthMm: number, pondingM: number): Stormwater {
  const runoffM3 = areaM2 * (depthMm / 1000);
  return {
    areaM2,
    depthMm,
    runoffM3,
    gardenM2: pondingM > 0 ? runoffM3 / pondingM : Infinity,
    pondingM,
  };
}
