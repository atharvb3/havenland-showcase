import type { Groundwater, SoilComponent } from "../api/types";

/**
 * A basement under a building, read off the real ground and the site's data:
 *
 * - The dig: the footprint plus working room round it (0.6 m), down to the basement floor, with
 *   the sides laid back so they stand (1.5:1, OSHA's slope for the weakest soil, a safe
 *   assumption until the soil is tested). The floor sits `depth` below the highest ground
 *   under the footprint.
 * - A walkout: where the ground falls a storey across the footprint, one side opens at grade.
 * - Water: the nearest monitored well's depth to water (an aquifer, not necessarily the water
 *   table at the site) against the dig, and the soil survey's drainage class at the site.
 */

export const OVERDIG = 0.6;
export const SIDE = 1.5;
const STEP = 0.5;

export interface BasementDig {
  /** The basement floor's level (the land grid's frame), m. */
  bottomM: number;
  cutM3: number;
  /** The dig's depth at its deepest and shallowest edge, m. */
  maxDepthM: number;
  minDepthM: number;
  /** The ground's fall across the footprint, m. */
  fallM: number;
}

export function basementDig(
  heightAt: (x: number, z: number) => number | null,
  x: number,
  z: number,
  rotY: number,
  width: number,
  depthOf: number,
  depth: number,
): BasementDig | null {
  const c = Math.cos(rotY);
  const s = Math.sin(rotY);
  const at = (u: number, v: number) => heightAt(x + u * c + v * s, z - u * s + v * c);
  const hw = width / 2;
  const hd = depthOf / 2;
  // The footprint's ground, for the floor level and the fall.
  let hi = -Infinity;
  let lo = Infinity;
  for (let u = -hw; u <= hw + 1e-9; u += STEP)
    for (let v = -hd; v <= hd + 1e-9; v += STEP) {
      const h = at(u, v);
      if (h == null) return null;
      hi = Math.max(hi, h);
      lo = Math.min(lo, h);
    }
  const bottom = hi - depth;
  // The dig: the footprint and its working room, then the laid-back sides as a wedge round it.
  const ow = hw + OVERDIG;
  const od = hd + OVERDIG;
  let cut = 0;
  let edgeDepth = 0;
  let edges = 0;
  const cell = STEP * STEP;
  for (let u = -ow + STEP / 2; u < ow; u += STEP)
    for (let v = -od + STEP / 2; v < od; v += STEP) {
      const h = at(u, v);
      if (h == null) return null;
      cut += Math.max(0, h - bottom) * cell;
      if (Math.abs(u) > ow - STEP || Math.abs(v) > od - STEP) {
        edgeDepth += Math.max(0, h - bottom);
        edges++;
      }
    }
  const mean = edges ? edgeDepth / edges : depth;
  cut += 2 * (2 * ow + 2 * od) * ((mean * mean * SIDE) / 2);
  return { bottomM: bottom, cutM3: cut, maxDepthM: hi - bottom, minDepthM: lo - bottom, fallM: hi - lo };
} // prettier-ignore

/** How near the basement floor the ground outside a wall must be for a door out, m. */
export const WALKOUT_STEP = 0.4;

/**
 * The side a walkout door goes on: of the ground levels at the middle of each outside wall,
 * the lowest one within WALKOUT_STEP of the basement floor; null when none is.
 */
export function walkoutSide(groundAtSides: number[], bottomM: number): number | null {
  let best: number | null = null;
  groundAtSides.forEach((g, i) => {
    if (g - bottomM < WALKOUT_STEP && (best == null || g < groundAtSides[best])) best = i;
  });
  return best;
}

export type BasementStatus = "pass" | "watch" | "fail" | "unknown";

export interface BasementCheck {
  id: string;
  label: string;
  status: BasementStatus;
  detail: string;
}

const WET = /poorly drained/i;

export function basementChecks(
  dig: BasementDig,
  depth: number,
  groundwater: Groundwater | null,
  soil: SoilComponent[] | null,
): BasementCheck[] {
  const out: BasementCheck[] = [];
  out.push({
    id: "walkout",
    label: "A walkout",
    status: dig.fallM >= 2.1 ? "pass" : "watch",
    detail:
      dig.fallM >= 2.1
        ? `The ground falls ${dig.fallM.toFixed(1)} m across the footprint: the low side can open at grade`
        : `The ground falls ${dig.fallM.toFixed(1)} m across the footprint: daylight from window wells only`,
  });
  const well = groundwater?.nearest_recent ?? groundwater?.nearest?.[0] ?? null;
  if (!well) {
    out.push({ id: "water", label: "Groundwater below the dig", status: "unknown", detail: "No monitored well with a water level nearby" });
  } else {
    const dtw = well.depth_to_water_ft * 0.3048;
    const margin = dtw - depth;
    out.push({
      id: "water",
      label: "Groundwater below the dig",
      status: margin >= 3 ? "pass" : margin >= 1 ? "watch" : "fail",
      detail: `The nearest monitored well (${well.distance_km.toFixed(1)} km) has water ${dtw.toFixed(1)} m down${well.measured ? ` (${well.measured.slice(0, 10)})` : ""}; the dig goes ${depth.toFixed(1)} m. A well measures its aquifer: water can sit higher on clay, so a test pit settles it`,
    });
  }
  const main = soil?.[0] ?? null;
  out.push(
    !main?.drainage
      ? { id: "soil", label: "Soil drains", status: "unknown", detail: "No drainage class in the soil survey here" }
      : {
          id: "soil",
          label: "Soil drains",
          status: WET.test(main.drainage) ? (/^(very )?poorly/i.test(main.drainage) ? "fail" : "watch") : main.hydrologic_group?.startsWith("D") ? "watch" : "pass",
          detail: `${main.component ?? "The main soil"}: ${main.drainage.toLowerCase()}${main.hydrologic_group ? `, hydrologic group ${main.hydrologic_group}` : ""} (USDA SSURGO)${WET.test(main.drainage) ? ": a wet basement unless drained and sealed" : ""}`,
        },
  );
  return out;
} // prettier-ignore
