import type { Block } from "../api/types";
import { allVolumes, pathLength, shapeArea, type HeightAt, type LandEdit } from "../terrain/edits";
import { grossFloorArea } from "./plan";
import { takeoff } from "./takeoff";

/**
 * The project in phases: each block and land edit is tagged with the phase it's built in
 * (untagged is the first), and each phase's quantities are added up. Earthworks are measured
 * in the order of the whole layout, each edit on the ground the earlier ones left, then counted
 * in the edit's phase. Only buildings are priced, at the takeoff's sourced median; the rest are
 * quantities, since there's no cited unit price for them yet.
 */

export const phaseOf = (x: { phase?: number | null }) => x.phase ?? 1;

export interface PhaseTotals {
  phase: number;
  buildings: number;
  floorM2: number;
  /** The buildings' rough cost, USD (null when none of them is priced). */
  buildingUsd: number | null;
  /** Buildings with no price (greenhouses, glass, existing). */
  unpriced: number;
  cutM3: number;
  fillM3: number;
  driveM: number;
  fenceM: number;
  /** Gravel and paving laid (drives' surfaces and surface edits), m². */
  hardM2: number;
  wells: number;
  septic: number;
  solarKw: number;
}

export function phaseTotals(blocks: Block[], edits: LandEdit[], base: HeightAt | null): PhaseTotals[] {
  const phases = [...new Set([...blocks.map(phaseOf), ...edits.map(phaseOf)])].sort((a, b) => a - b);
  const vols = base ? allVolumes(base, edits) : null;
  return phases.map((phase) => {
    const bs = blocks.filter((b) => phaseOf(b) === phase);
    const es = edits.map((e, i) => ({ e, i })).filter(({ e }) => phaseOf(e) === phase);
    const plans = bs.flatMap((b) => (b.plan && !b.existing ? [b.plan] : []));
    const costs = plans.map((p) => takeoff(p).costUsd);
    const priced = costs.filter((c): c is number => c != null);
    return {
      phase,
      buildings: plans.length,
      floorM2: plans.reduce((s, p) => s + grossFloorArea(p), 0),
      buildingUsd: priced.length ? priced.reduce((s, c) => s + c, 0) : null,
      unpriced: costs.length - priced.length,
      cutM3: es.reduce((s, { i }) => s + (vols?.[i]?.cutM3 ?? 0), 0),
      fillM3: es.reduce((s, { i }) => s + (vols?.[i]?.fillM3 ?? 0), 0),
      driveM: es.reduce((s, { e }) => s + (e.type === "drive" ? pathLength(e.shape) : 0), 0),
      fenceM: es.reduce((s, { e }) => s + (e.type === "fence" ? pathLength(e.shape) : 0), 0),
      hardM2: es.reduce(
        (s, { e }) =>
          s +
          (e.type === "drive" && e.surface !== "dirt"
            ? pathLength(e.shape) * e.shape.w
            : e.type === "surface" && (e.material === "gravel" || e.material === "paving")
              ? shapeArea(e.shape)
              : 0),
        0,
      ),
      wells: bs.filter((b) => b.type === "well").length,
      septic: bs.filter((b) => b.type === "septic").length,
      solarKw: bs.filter((b) => b.type === "solar_row").reduce((s, b) => s + (b.kw ?? 0), 0),
    };
  });
} // prettier-ignore
