import type { Block, SoilUnit } from "../api/types";
import { treesByZone, type Footprint } from "../building/defensible";
import { padEarthworks, type PadEarthworks } from "../building/earthworks";
import { outsideSize } from "../building/plan";
import { setbackChecks, type SetbackCheck } from "../building/setbacks";
import { envelope, heatingKwhYear, type Assumptions, type Envelope } from "../building/systems";

/**
 * The land layout's analyses for the report, the same ones the 3D view runs: well and septic
 * setbacks, each building's pad earthworks, the trees in each defensible-space zone, and the
 * heat the buildings need. Each part is null when what it needs is missing (no land heights,
 * no trees mapped, no degree days), so the report can say "unknown" instead of guessing.
 */

export interface LayoutAnalysis {
  setbacks: SetbackCheck[] | null;
  /** Each building's pad, and the soil map unit under its centre (null: unknown). */
  earthworks: { name: string; pad: PadEarthworks | null; soil: SoilUnit | null }[];
  /** Trees per zone (0, 1, 2) around the buildings; null without a tree map. */
  fire: { counts: number[] | null; buildings: number };
  heating: { env: Envelope; kwhYear: number | null } | null;
}

export interface LayoutInput {
  blocks: Block[];
  /** Parcel boundary in the land frame (metres east, south of the site). */
  boundary: [number, number][] | null;
  heightAt: ((x: number, z: number) => number | null) | null;
  trees: [number, number, number, number][] | null;
  hddF: number | null;
  assumptions: Assumptions;
  /** The soil map unit at a land-frame point, when a soil map is loaded. */
  soilAt?: ((x: number, z: number) => SoilUnit | null) | null;
}

export function footprints(blocks: Block[]): Footprint[] {
  return blocks
    .filter((b) => b.plan)
    .map((b) => {
      // To the outside face of the walls, as everywhere else (plan.outsideSize).
      const out = outsideSize(b.plan!);
      return {
        x: b.position[0],
        z: b.position[2],
        halfW: out.w / 2,
        halfD: out.d / 2,
        rotY: b.rotation_y,
      };
    });
}

export function layoutAnalysis(input: LayoutInput): LayoutAnalysis {
  const { blocks, boundary, heightAt, trees, hddF, assumptions, soilAt } = input;
  const buildings = blocks.filter((b) => b.plan);
  const fp = footprints(blocks);
  const env = envelope(blocks, assumptions);
  return {
    setbacks: blocks.some((b) => b.type === "well" || b.type === "septic")
      ? setbackChecks({ blocks, boundary, heightAt, soilAt: soilAt ?? null })
      : null,
    earthworks: buildings.map((b) => ({
      name: b.plan!.name,
      pad: heightAt
        ? padEarthworks(
            heightAt,
            b.position[0],
            b.position[2],
            b.rotation_y,
            b.plan!.width,
            b.plan!.depth,
          )
        : null,
      soil: soilAt?.(b.position[0], b.position[2]) ?? null,
    })),
    fire: { counts: trees && fp.length ? treesByZone(trees, fp) : null, buildings: fp.length },
    heating:
      env.volumeM3 > 0 ? { env, kwhYear: hddF == null ? null : heatingKwhYear(env, hddF) } : null,
  };
}
