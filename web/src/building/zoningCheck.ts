import type { Zoning, ZoningRule } from "../api/types";
import { distanceTo, type Footprint } from "./defensible";
import { between, corners, insideRing } from "./setbacks";

/**
 * Zoning checks on a layout: the district's cited rules (GET /zoning) against the placed
 * buildings and the parcel. Each check names the rule it applies and its citation; a check the
 * layout or the data can't answer is "unknown", never a pass.
 *
 * Setbacks need to know which parcel line is the front: a line along a mapped road is a street
 * line, the longest of those the front, the line facing away from it the rear, and the rest
 * sides. With no roads to go by, every line is held to the largest setback and the check says
 * so. Heights are to the ridge from the ground floor, which may differ from the ordinance's own
 * measuring rule.
 */

const FT = 0.3048;
const SQFT = FT * FT;
const ACRE_SQFT = 43_560;

export type ZStatus = "pass" | "watch" | "fail" | "unknown";

export interface ZoningCheck {
  id: string;
  label: string;
  status: ZStatus;
  /** What was found, with the numbers. */
  found: string;
  rule?: ZoningRule;
}

export interface ZBuilding {
  name: string;
  footprint: Footprint;
  /** Lived in (bedrooms, or a house or cabin), so a dwelling or an ADU. */
  dwelling: boolean;
  floorM2: number | null;
  heightM: number | null;
  storeys: number | null;
  /** Placed as the house (a house block): the main dwelling, ahead of a bigger cabin. */
  house?: boolean;
}

export interface ZoningInput {
  zoning: Zoning;
  /** The parcel ring in the land frame; null with no parcel drawn. */
  parcel: [number, number][] | null;
  /** The lot's area: the assessor's, else the mapped (m²); null with no parcel. */
  lotM2: number | null;
  lotSource: string;
  roads: [number, number][][] | null;
  buildings: ZBuilding[];
  /** Ground the land edits disturb, m². */
  disturbedM2: number;
}

export type EdgeKind = "front" | "street" | "rear" | "side";

function segDist(p: [number, number], a: [number, number], b: [number, number]): number {
  const dx = b[0] - a[0];
  const dz = b[1] - a[1];
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / (dx * dx + dz * dz || 1)));
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dz);
} // prettier-ignore

/** Each parcel edge's kind from the mapped roads (null when the roads are unknown). */
export function edgeKinds(
  parcel: [number, number][],
  roads: [number, number][][] | null,
  nearM = 30,
): EdgeKind[] | null {
  if (!roads) return null;
  const n = parcel.length;
  const edges = parcel.map((a, i) => [a, parcel[(i + 1) % n]] as const);
  const nearRoad = edges.map(([a, b]) => {
    const mid: [number, number] = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    return roads.some((road) => road.slice(1).some((q, k) => segDist(mid, road[k], q) <= nearM));
  });
  const len = edges.map(([a, b]) => Math.hypot(b[0] - a[0], b[1] - a[1]));
  const streets = edges.map((_, i) => i).filter((i) => nearRoad[i]);
  if (!streets.length) return null; // no line on a road: can't tell the front
  const front = streets.reduce((a, b) => (len[b] > len[a] ? b : a));
  // The rear: the edge whose direction runs most opposite the front's.
  const dir = (i: number) => {
    const [a, b] = edges[i];
    return [(b[0] - a[0]) / len[i], (b[1] - a[1]) / len[i]];
  };
  const fd = dir(front);
  let rear = -1;
  let most = 0;
  edges.forEach((_, i) => {
    if (nearRoad[i]) return;
    const d = dir(i);
    const dot = fd[0] * d[0] + fd[1] * d[1];
    if (dot < most) [most, rear] = [dot, i];
  });
  return edges.map((_, i) =>
    i === front ? "front" : nearRoad[i] ? "street" : i === rear ? "rear" : "side",
  );
}

const ruleOf = (z: Zoning, id: string) => z.rules.find((r) => r.id === id);
const ft = (m: number) => `${Math.round(m / FT)} ft`;

/** The main dwelling: the largest house block, else the largest dwelling. */
export function mainDwelling(dwellings: ZBuilding[]): ZBuilding | null {
  const pool = dwellings.some((b) => b.house) ? dwellings.filter((b) => b.house) : dwellings;
  return pool.length ? pool.reduce((a, b) => ((b.floorM2 ?? 0) > (a.floorM2 ?? 0) ? b : a)) : null;
}

export function zoningChecks(input: ZoningInput): ZoningCheck[] {
  const { zoning: z, parcel } = input;
  // Two buildings of the same name read apart ("Two-bedroom house 1", "… 2").
  const seen = new Map<string, number>();
  const counts = new Map<string, number>();
  for (const b of input.buildings) counts.set(b.name, (counts.get(b.name) ?? 0) + 1);
  const buildings = input.buildings.map((b) => {
    if ((counts.get(b.name) ?? 0) < 2) return b;
    const k = (seen.get(b.name) ?? 0) + 1;
    seen.set(b.name, k);
    return { ...b, name: `${b.name} ${k}` };
  });
  const out: ZoningCheck[] = [];
  if (z.status === "unknown") return out;

  // Lot size.
  const minLot = ruleOf(z, "min_lot_sqft");
  if (minLot?.value != null) {
    if (input.lotM2 == null) {
      out.push({ id: "lot", label: "Lot size", status: "unknown", found: "no parcel drawn", rule: minLot });
    } else {
      const sq = input.lotM2 / SQFT;
      out.push({
        id: "lot",
        label: "Lot size",
        status: sq >= minLot.value ? "pass" : "fail",
        found:
          `${Math.round(sq).toLocaleString("en-US")} sq ft (${(sq / ACRE_SQFT).toFixed(2)} ac, ${input.lotSource}) against ${minLot.value.toLocaleString("en-US")} sq ft` +
          (sq >= minLot.value ? "" : ": smaller than the district's least; it may still be a legal lot of record, ask the county"),
        rule: minLot,
      });
    }
  }

  // Coverage.
  const cover = ruleOf(z, "max_coverage_pct");
  if (cover?.value != null && buildings.length) {
    if (input.lotM2 == null) {
      out.push({ id: "coverage", label: "Lot coverage", status: "unknown", found: "no parcel drawn", rule: cover });
    } else {
      const roofed = buildings.reduce((s, b) => s + 4 * b.footprint.halfW * b.footprint.halfD, 0);
      const pct = (100 * roofed) / input.lotM2;
      out.push({
        id: "coverage",
        label: "Lot coverage",
        status: pct <= cover.value ? (pct > 0.9 * cover.value ? "watch" : "pass") : "fail",
        found: `buildings cover ${pct.toFixed(1)}% of the lot (${Math.round(roofed / SQFT).toLocaleString("en-US")} sq ft) against ${cover.value}%`,
        rule: cover,
      });
    }
  }

  // Height and storeys.
  const height = ruleOf(z, "max_height_ft");
  const stories = ruleOf(z, "max_stories");
  for (const b of buildings) {
    if (height?.value != null) {
      const limit = height.value * FT;
      out.push({
        id: `height-${b.name}`,
        label: `Height: ${b.name}`,
        status: b.heightM == null ? "unknown" : b.heightM > limit ? "fail" : b.heightM > limit - FT ? "watch" : "pass",
        found: b.heightM == null ? "height not known" : `${ft(b.heightM)} to the ridge against ${height.value} ft`,
        rule: height,
      });
    }
    if (stories?.value != null && b.storeys != null && b.storeys > stories.value) {
      out.push({
        id: `stories-${b.name}`,
        label: `Storeys: ${b.name}`,
        status: "fail",
        found: `${b.storeys} storeys against ${stories.value}`,
        rule: stories,
      });
    }
  }

  // Space between buildings.
  const spacing = ruleOf(z, "building_spacing_ft");
  if (spacing?.value != null && buildings.length > 1) {
    let least = Infinity;
    let pair = "";
    for (let i = 0; i < buildings.length; i++)
      for (let j = i + 1; j < buildings.length; j++) {
        const d = between(buildings[i].footprint, buildings[j].footprint);
        if (d < least) [least, pair] = [d, `${buildings[i].name} and ${buildings[j].name}`];
      }
    out.push({
      id: "spacing",
      label: "Space between buildings",
      status: least >= spacing.value * FT ? "pass" : "fail",
      found: `closest: ${pair}, ${ft(least)} apart, against ${spacing.value} ft`,
      rule: spacing,
    });
  }

  // Dwellings: the largest is the house; the other lived-in buildings are detached ADUs.
  const adu = ruleOf(z, "adu");
  const dwellings = buildings.filter((b) => b.dwelling);
  if (dwellings.length > 1) {
    if (!adu) {
      out.push({
        id: "adu",
        label: "More than one dwelling",
        status: "unknown",
        found: `${dwellings.length} dwellings placed; whether more than one is allowed here isn't entered`,
      });
    } else {
      const main = mainDwelling(dwellings)!;
      const sorted = [main, ...dwellings.filter((b) => b !== main)];
      const extra = sorted.slice(1);
      const acre = input.lotM2 != null && input.lotM2 / SQFT >= ACRE_SQFT;
      const allowed = acre ? 2 : 1; // detached: one, and one more on an acre or more (§537.B.1)
      const sizes = extra.map((b) => (b.floorM2 == null ? null : b.floorM2 / SQFT));
      const caps = extra.map((_, i) => (i === 0 ? 1000 : 1500));
      const tooBig = sizes.some((s, i) => s != null && s > caps[i]);
      out.push({
        id: "adu",
        label: "Accessory dwellings",
        status: extra.length > allowed || tooBig ? "fail" : sizes.some((s) => s == null) ? "unknown" : "pass",
        found:
          `${sorted[0].name} is the house; ${extra.map((b, i) => `${b.name} ${sizes[i] == null ? "(size unknown)" : `${Math.round(sizes[i]!)} sq ft`}`).join(", ")} as detached ADUs: ` +
          `${allowed} allowed${acre ? " on an acre or more" : " under an acre"}, up to 1,000 sq ft (the second up to 1,500)`,
        rule: adu,
      });
    }
  }

  // Setbacks, line by line.
  const setback = {
    front: ruleOf(z, "front_ft")?.value ?? null,
    street: ruleOf(z, "street_side_ft")?.value ?? null,
    rear: ruleOf(z, "rear_ft")?.value ?? null,
    side: ruleOf(z, "side_ft")?.value ?? null,
  };
  const anySetback = Object.values(setback).some((v) => v != null);
  if (anySetback && buildings.length) {
    const front = ruleOf(z, "front_ft") ?? ruleOf(z, "side_ft")!;
    if (!parcel) {
      out.push({ id: "setbacks", label: "Setbacks", status: "unknown", found: "no parcel drawn", rule: front });
    } else {
      const kinds = edgeKinds(parcel, input.roads);
      const largest = Math.max(...Object.values(setback).map((v) => v ?? 0));
      const n = parcel.length;
      const main = mainDwelling(dwellings);
      for (const b of buildings) {
        // Outside the parcel altogether: no setback can be met.
        const out_ = corners(b.footprint).filter(([x, zz]) => !insideRing(parcel, x, zz)).length;
        if (out_) {
          out.push({
            id: `setback-${b.name}`,
            label: `Setbacks: ${b.name}`,
            status: "fail",
            found: out_ === 4 ? "outside the parcel" : "partly outside the parcel",
            rule: front,
          });
          continue;
        }
        // A detached ADU's rear and side setbacks are 5 ft (§537.B.3); the front as the house's.
        const isAdu = adu && b.dwelling && b !== main;
        let worst: { short: number; kind: string; need: number; got: number } | null = null;
        for (let i = 0; i < n; i++) {
          const a = parcel[i];
          const c = parcel[(i + 1) % n];
          const kind: EdgeKind | null = kinds ? kinds[i] : null;
          let need = kind ? (setback[kind] ?? largest) : largest;
          if (isAdu && kind && kind !== "front" && kind !== "street") need = 5;
          const got = Math.min(...corners(b.footprint).map((p) => segDist(p, a, c)), distanceTo(b.footprint, (a[0] + c[0]) / 2, (a[1] + c[1]) / 2));
          const short = need * FT - got;
          if (!worst || short > worst.short) worst = { short, kind: kind ?? "any", need, got };
        }
        if (!worst) continue;
        const ok = worst.short <= 0;
        out.push({
          id: `setback-${b.name}`,
          label: `Setbacks: ${b.name}`,
          status: ok ? "pass" : kinds ? "fail" : "watch",
          found: ok
            ? `clear of every line (closest ${ft(worst.got)} to a ${worst.kind === "any" ? "parcel" : worst.kind} line, ${worst.need} ft needed)`
            : `${ft(worst.got)} from the ${worst.kind === "any" ? "parcel" : worst.kind} line, ${worst.need} ft needed` +
              (kinds ? "" : " (no mapped road to tell the front by, so every line is held to the largest setback)"),
          rule: front,
        });
      }
    }
  }

  // Grading permits.
  const grading = z.other_rules.find((r) => r.id === "grading_permit_acres");
  if (grading?.value != null) {
    const ac = input.disturbedM2 / (ACRE_SQFT * SQFT);
    out.push({
      id: "grading",
      label: "Site development permit",
      status: ac >= grading.value ? "watch" : "pass",
      found:
        ac >= grading.value
          ? `the land edits disturb ${ac.toFixed(2)} ac: a permit is needed unless it's agricultural, or for your own use 300 ft or more from a navigable waterway`
          : `the land edits disturb ${ac.toFixed(2)} ac, under ${grading.value} acre`,
      rule: grading,
    });
  }
  return out;
} // prettier-ignore
