import type { Block } from "../api/types";
import { blockExtent } from "../ai/siteEdit";
import { footprintArea } from "../scene/existing";
import { pathLength, shapeArea, type LandEdit } from "../terrain/edits";
import { outsideSize } from "./plan";

/**
 * Impervious surface: the ground a layout covers so rain can't soak in. Stormwater rules key
 * on it (the law layer will apply the district's limits); for now it's measured. Roofs are
 * building footprints to the outside face of the walls; paved drives and paving are hard;
 * gravel is listed on its own, since some counties count it and some don't. Lawns, beds,
 * mulch, ponds and solar rows aren't counted.
 */

export interface CoverageItem {
  label: string;
  kind: "roof" | "paved" | "gravel";
  m2: number;
}

export interface Coverage {
  items: CoverageItem[];
  roofM2: number;
  pavedM2: number;
  gravelM2: number;
  /** Roofs and paving. */
  imperviousM2: number;
}

const BLOCK_LABEL: Partial<Record<Block["type"], string>> = {
  barn: "Barn",
  tank: "Water tank",
  driveway: "Driveway block",
};

export function coverage(blocks: Block[], edits: LandEdit[]): Coverage {
  const items: CoverageItem[] = [];
  for (const b of blocks) {
    const k = b.scale ?? 1;
    if (b.existing) {
      if (b.existing.demolish) continue;
      items.push({ label: b.existing.use ?? "Existing building", kind: "roof", m2: footprintArea(b.existing.footprint) });
    } else if (b.plan) {
      const s = outsideSize(b.plan);
      items.push({ label: b.plan.name, kind: "roof", m2: s.w * s.d });
    } else if (b.type === "tank") {
      items.push({ label: BLOCK_LABEL.tank!, kind: "roof", m2: Math.PI * 1.5 * 1.5 * k * k });
    } else if (b.type === "barn" || b.type === "driveway") {
      const e = blockExtent(b);
      items.push({ label: BLOCK_LABEL[b.type]!, kind: b.type === "barn" ? "roof" : "gravel", m2: 4 * e.halfW * e.halfD * k * k });
    }
  }
  for (const e of edits) {
    if (e.type === "drive" && e.surface !== "dirt") {
      items.push({ label: e.name || "Graded driveway", kind: e.surface === "paved" ? "paved" : "gravel", m2: pathLength(e.shape) * e.shape.w });
    } else if (e.type === "surface" && (e.material === "paving" || e.material === "gravel")) {
      items.push({ label: e.name || (e.material === "paving" ? "Paving" : "Gravel"), kind: e.material === "paving" ? "paved" : "gravel", m2: shapeArea(e.shape) });
    }
  }
  const sum = (kind: CoverageItem["kind"]) => items.filter((i) => i.kind === kind).reduce((s, i) => s + i.m2, 0);
  const roofM2 = sum("roof");
  const pavedM2 = sum("paved");
  return { items, roofM2, pavedM2, gravelM2: sum("gravel"), imperviousM2: roofM2 + pavedM2 };
} // prettier-ignore
