import type { Block } from "../api/types";
import {
  allVolumes,
  driveReport,
  editedHeightAt,
  pathLength,
  plantPoints,
  type HeightAt,
  type LandEdit,
} from "../terrain/edits";
import { coverage } from "./coverage";
import { allRooms, grossFloorArea, storeys, validatePlan } from "./plan";

/**
 * The measured facts of one layout, for setting versions side by side: what's built, what it
 * covers, what earth moves. Every number is computed from the layout itself (and the land's
 * elevation grid, for earthworks); a value that can't be measured is null, shown "unknown".
 */

export type Better = "lower" | "higher";

export interface SummaryRow {
  key: string;
  label: string;
  value: number | null;
  unit: "" | "m" | "m²" | "m³" | "%" | "kW";
  /** Which way is better, where that's plain (less earth moved, fewer plan problems). */
  better?: Better;
  /** Why a null value is unknown. */
  why?: string;
}

export function layoutSummary(
  blocks: Block[],
  edits: LandEdit[],
  base: HeightAt | null,
): SummaryRow[] {
  const plans = blocks.flatMap((b) => (b.plan ? [b.plan] : []));
  const cov = coverage(blocks, edits);
  const rows: SummaryRow[] = [
    { key: "buildings", label: "Buildings designed", value: plans.length, unit: "" },
    {
      key: "existing",
      label: "Existing buildings kept",
      value: blocks.filter((b) => b.existing).length,
      unit: "",
    },
    {
      key: "floor",
      label: "Floor area (gross)",
      value: plans.reduce((sum, p) => sum + grossFloorArea(p), 0),
      unit: "m²",
    },
    {
      key: "storeys",
      label: "Most storeys",
      value: plans.length ? Math.max(...plans.map(storeys)) : 0,
      unit: "",
    },
    {
      key: "bedrooms",
      label: "Bedrooms",
      value: plans.reduce((n, p) => n + allRooms(p).filter((r) => r.type === "bedroom").length, 0),
      unit: "",
    },
    {
      key: "problems",
      label: "Plans with problems",
      value: plans.filter((p) => validatePlan(p).length > 0).length,
      unit: "",
      better: "lower",
    },
    { key: "roof", label: "Roofs", value: cov.roofM2, unit: "m²" },
    {
      key: "impervious",
      label: "Roofs and paving",
      value: cov.imperviousM2,
      unit: "m²",
      better: "lower",
    },
    { key: "gravel", label: "Gravel", value: cov.gravelM2, unit: "m²" },
    {
      key: "solar",
      label: "Solar",
      value: blocks.filter((b) => b.type === "solar_row").reduce((s, b) => s + (b.kw ?? 0), 0),
      unit: "kW",
    },
  ];

  // Earthworks, each edit against the ground the edits before it left.
  const vols = base ? allVolumes(base, edits) : null;
  const known = vols && vols.every((v) => v != null);
  const why = !base ? "no elevation grid" : "an edit reaches off the land";
  const sum = (f: (v: NonNullable<NonNullable<typeof vols>[number]>) => number) =>
    known ? vols!.reduce((s, v) => s + f(v!), 0) : null;
  const cut = sum((v) => v.cutM3);
  const fill = sum((v) => v.fillM3);
  rows.push(
    { key: "cut", label: "Earth cut", value: cut, unit: "m³", better: "lower", why },
    { key: "fill", label: "Earth filled", value: fill, unit: "m³", better: "lower", why },
    {
      key: "haul",
      label: "Soil to haul in or out",
      value: cut != null && fill != null ? Math.abs(cut - fill) : null,
      unit: "m³",
      better: "lower",
      why,
    },
    {
      key: "disturbed",
      label: "Ground disturbed",
      value: sum((v) => v.areaM2),
      unit: "m²",
      better: "lower",
      why,
    },
    { key: "water", label: "Water held (ponds)", value: sum((v) => v.waterM3), unit: "m³", why },
  );

  // Drives: total length and the steepest stretch of any of them.
  const drives = edits.flatMap((e, i) => (e.type === "drive" ? [{ e, i }] : []));
  const reports = base
    ? drives.map(({ e, i }) => driveReport(e, editedHeightAt(base, edits.slice(0, i))))
    : [];
  rows.push(
    {
      key: "drive",
      label: "Driveway length",
      value: drives.reduce((s, { e }) => s + pathLength(e.shape), 0),
      unit: "m",
    },
    {
      key: "grade",
      label: "Steepest driveway grade",
      value: !drives.length
        ? null
        : reports.every((r) => r)
          ? Math.max(...reports.map((r) => r!.maxGrade * 100))
          : null,
      unit: "%",
      better: "lower",
      why: !drives.length ? "no driveway" : why,
    },
    {
      key: "fence",
      label: "Fencing",
      value: edits.reduce((s, e) => s + (e.type === "fence" ? pathLength(e.shape) : 0), 0),
      unit: "m",
    },
    {
      key: "trees",
      label: "Trees planted",
      value: edits.reduce((n, e) => n + (e.type === "plant" ? plantPoints(e).length : 0), 0),
      unit: "",
    },
  );
  return rows;
}

/** A value's change from the reference, signed, or null when either is unknown. */
export function delta(a: number | null, ref: number | null): number | null {
  return a == null || ref == null ? null : a - ref;
}
