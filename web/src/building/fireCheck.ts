import { distanceTo, ZONES, type Footprint } from "./defensible";
import { between } from "./setbacks";
import { CROWN_GAP_FT } from "../terrain/thinning";
import { inside, outline, type LandEdit } from "../terrain/edits";

/**
 * Fire readiness, building by building: the defensible-space zones turned into a checklist with
 * a verdict and a fix for each item. The items and their thresholds come from three published
 * sources, named on each item:
 *
 * - IBHS Wildfire Prepared Home (Insurance Institute for Business & Home Safety): a Class A
 *   roof; nothing combustible within 5 ft of the walls (Zone 0), fences and decks included;
 * - CAL FIRE's defensible-space guidance: tree crowns 10 ft apart on slopes under 20%, 20 ft
 *   on 20–40%, 30 ft steeper (as terrain/thinning.ts), out to 100 ft;
 * - NFPA Firewise USA: outbuildings and other things that burn moved out of the 30 ft zone.
 *
 * What the app can't see (vents, gutters, eaves, the base of the walls, shrubs under 1.5 m) is
 * listed as "to check" rather than passed. Materials are judged by kind: a metal, slate or
 * clay-tile roof is Class A as normally installed, but the rating belongs to the product and
 * its assembly, so the item says to confirm it.
 */

const FT = 0.3048;
const ZONE0_M = ZONES[0].outerM;
const ZONE1_M = ZONES[1].outerM;
const ZONE2_M = ZONES[2].outerM;

export type FireStatus = "pass" | "watch" | "fail" | "check";

export interface FireItem {
  id: string;
  label: string;
  status: FireStatus;
  /** What was found, with the numbers. */
  found: string;
  /** What to do about it (empty on a pass). */
  fix: string;
  source: "IBHS" | "CAL FIRE" | "NFPA Firewise";
}

export interface FireBuilding {
  name: string;
  items: FireItem[];
  /** Crown spacing for this building's ground, and the area to thin (zones 1–2). */
  gapFt: 10 | 20 | 30;
  slopePct: number | null;
  counts: { pass: number; watch: number; fail: number; check: number };
}

export interface FireInput {
  buildings: {
    name: string;
    footprint: Footprint;
    /** Materials keys from the plan (null for an existing building: unknown). */
    roof: string | null;
    exterior: string | null;
  }[];
  /** Standing trees [x, z, height, crown radius]; null when there's no canopy map. */
  trees: [number, number, number, number][] | null;
  edits: readonly LandEdit[];
  heightAt: (x: number, z: number) => number | null;
}

const CLASS_A = new Set(["standing_seam", "slate", "clay_tile", "corrugated_metal"]);
const NONCOMBUSTIBLE_WALLS = new Set(["stucco", "brick", "concrete", "corrugated_metal"]);
const WOOD_WALLS = new Set(["cedar_siding", "weathered_siding", "black_planks", "white_planks"]);
const MAT = (k: string) => k.replace(/_/g, " ");

/** Mean slope (%) of the ground from the walls out to 100 ft, sampled on rings. */
export function slopeAround(f: Footprint, heightAt: FireInput["heightAt"]): number | null {
  let sum = 0;
  let n = 0;
  for (const d of [ZONE1_M, (ZONE1_M + ZONE2_M) / 2, ZONE2_M]) {
    const ring = ringAround(f, d, 24);
    for (const [x, z] of ring) {
      const h0 = heightAt(x, z);
      const hx = heightAt(x + 2, z);
      const hz = heightAt(x, z + 2);
      if (h0 == null || hx == null || hz == null) continue;
      sum += Math.hypot(hx - h0, hz - h0) / 2;
      n++;
    }
  }
  return n ? (100 * sum) / n : null;
}

function ringAround(f: Footprint, d: number, steps: number): [number, number][] {
  const out: [number, number][] = [];
  const c = Math.cos(f.rotY);
  const s = Math.sin(f.rotY);
  for (let i = 0; i < steps; i++) {
    const a = (i / steps) * 2 * Math.PI;
    // A point d out from the rectangle, roughly: scale the half-sizes up by d.
    const u = Math.cos(a) * (f.halfW + d);
    const v = Math.sin(a) * (f.halfD + d);
    out.push([f.x + u * c + v * s, f.z - u * s + v * c]);
  }
  return out;
}

/** CAL FIRE's crown gap for a slope: 10 ft under 20%, 20 ft to 40%, 30 ft steeper. */
export function crownGapFt(slopePct: number | null): 10 | 20 | 30 {
  const i = slopePct == null || slopePct < 20 ? 0 : slopePct <= 40 ? 1 : 2;
  return CROWN_GAP_FT[i].ft;
}

/** Does any part of the edit's ground come within `d` metres of the footprint? */
function editWithin(e: LandEdit, f: Footprint, d: number): boolean {
  const pts = outline(e.shape, 32);
  // Along every edge, every half metre: a long straight fence has only its ends as corners.
  for (let i = 0; i < pts.length; i++) {
    const [x0, z0] = pts[i];
    const [x1, z1] = pts[(i + 1) % pts.length];
    const steps = Math.max(1, Math.ceil(Math.hypot(x1 - x0, z1 - z0) / 0.5));
    for (let k = 0; k <= steps; k++) {
      const t = k / steps;
      if (distanceTo(f, x0 + (x1 - x0) * t, z0 + (z1 - z0) * t) <= d) return true;
    }
  }
  // A shape that wraps the building: its centre or the building's inside it.
  return inside(e.shape, f.x, f.z);
}

/**
 * The area to thin round a building so every crown the spacing item counts is in it: the
 * footprint grown by 100 ft and by the widest crown (a tree counts when its crown's edge comes
 * within 100 ft, so its trunk can stand that much further out). A rectangle: the zone's
 * outline is a rounded rectangle, which an ellipse misses at the corners.
 */
export function thinningShape(f: Footprint, trees: readonly [number, number, number, number][]) {
  const widest = trees.reduce((m, t) => Math.max(m, t[3]), 0);
  const grow = ZONE2_M + widest + 0.5;
  return {
    kind: "rect" as const,
    x: f.x,
    z: f.z,
    w: 2 * (f.halfW + grow),
    d: 2 * (f.halfD + grow),
    rot: f.rotY,
  };
}

export function fireCheck(input: FireInput): FireBuilding[] {
  const all = input.buildings.map((b) => b.footprint);
  return input.buildings.map((b, k) => {
    const f = b.footprint;
    const items: FireItem[] = [];
    const slopePct = slopeAround(f, input.heightAt);
    const gapFt = crownGapFt(slopePct);

    // Roof.
    if (b.roof == null) {
      items.push({
        id: "roof",
        label: "Class A roof",
        status: "check",
        found: "an existing building: its roofing isn't known",
        fix: "Look at the roof: metal, tile, slate or Class A asphalt shingle; wood shakes are the worst case.",
        source: "IBHS",
      });
    } else if (CLASS_A.has(b.roof)) {
      items.push({
        id: "roof",
        label: "Class A roof",
        status: "pass",
        found: `${MAT(b.roof)}: Class A as normally installed`,
        fix: "Confirm the product's Class A listing (the rating is for the roof assembly).",
        source: "IBHS",
      });
    } else {
      items.push({
        id: "roof",
        label: "Class A roof",
        status: "watch",
        found: `${MAT(b.roof)}: no fire class for this roofing`,
        fix: "Use a Class A roof (metal, tile, slate), or a glazing listed for the purpose.",
        source: "IBHS",
      });
    }

    // Walls.
    if (b.exterior == null) {
      items.push({
        id: "walls",
        label: "Walls that don't burn",
        status: "check",
        found: "an existing building: its siding isn't known",
        fix: "Noncombustible siding (fiber cement, stucco, masonry, metal) resists embers and flames best.",
        source: "IBHS",
      });
    } else if (NONCOMBUSTIBLE_WALLS.has(b.exterior)) {
      items.push({
        id: "walls",
        label: "Walls that don't burn",
        status: "pass",
        found: `${MAT(b.exterior)}: noncombustible`,
        fix: "",
        source: "IBHS",
      });
    } else {
      items.push({
        id: "walls",
        label: "Walls that don't burn",
        status: "watch",
        found: WOOD_WALLS.has(b.exterior)
          ? `${MAT(b.exterior)}: wood, combustible`
          : `${MAT(b.exterior)}: large glazing (radiant heat breaks single panes)`,
        fix: WOOD_WALLS.has(b.exterior)
          ? "Use fiber cement, stucco, masonry or metal siding, or at least the bottom 6 in noncombustible."
          : "Use tempered, dual-pane glass.",
        source: "IBHS",
      });
    }

    // Zone 0: trees, combustible surfaces, wooden fences and decks within 5 ft.
    const trees = input.trees;
    const crownIn = (d: number) =>
      (trees ?? []).filter(([x, z, , w]) => distanceTo(f, x, z) - w <= d);
    if (!trees) {
      items.push({
        id: "zone0-trees",
        label: "Zone 0 (0–5 ft) clear of trees",
        status: "check",
        found: "no tree map here",
        fix: "Keep branches and crowns more than 5 ft from the walls and roof.",
        source: "IBHS",
      });
    } else {
      const n = crownIn(ZONE0_M).length;
      items.push({
        id: "zone0-trees",
        label: "Zone 0 (0–5 ft) clear of trees",
        status: n ? "fail" : "pass",
        found: n
          ? `${n} mapped crown${n === 1 ? "" : "s"} within 5 ft of the walls`
          : "no mapped crown within 5 ft",
        fix: n
          ? "Remove or cut back those crowns so nothing overhangs the roof or reaches the walls."
          : "",
        source: "IBHS",
      });
    }
    const z0 = input.edits.filter((e) => editWithin(e, f, ZONE0_M));
    const mulch = z0.filter(
      (e) =>
        (e.type === "surface" &&
          (e.material === "mulch" || e.material === "garden" || e.material === "lawn")) ||
        e.cover === "mulch",
    );
    const woodFence = z0.filter(
      (e) => e.type === "fence" && (e.kind === "board" || e.kind === "rail"),
    );
    const decks = z0.filter((e) => e.type === "deck");
    items.push({
      id: "zone0-ground",
      label: "Zone 0 ground that doesn't burn",
      status: mulch.length ? "fail" : "check",
      found: mulch.length
        ? `${mulch.map((e) => e.name ?? (e.type === "surface" ? e.material : "mulch cover")).join(", ")} within 5 ft`
        : "nothing combustible laid within 5 ft in the layout; shrubs and wood piles aren't mapped",
      fix: mulch.length
        ? "Use gravel, pavers or bare mineral soil in the first 5 ft; move beds and mulch out."
        : "Keep the first 5 ft to gravel, pavers or bare soil, with no shrubs or stored wood.",
      source: "IBHS",
    });
    if (woodFence.length) {
      items.push({
        id: "zone0-fence",
        label: "No wood fence within 5 ft",
        status: "fail",
        found: `${woodFence.length} wood fence${woodFence.length === 1 ? " reaches" : "s reach"} within 5 ft`,
        fix: "Make the 5 ft of fence nearest the building metal or masonry.",
        source: "IBHS",
      });
    }
    if (decks.length) {
      items.push({
        id: "zone0-deck",
        label: "Deck by the walls",
        status: "watch",
        found: `a deck within 5 ft of the walls`,
        fix: "Keep the ground under the deck bare or gravel, and use noncombustible decking for its first 5 ft.",
        source: "IBHS",
      });
    }

    // Zones 1–2: crown spacing for the slope.
    if (trees) {
      const near = crownIn(ZONE2_M).filter(([x, z, , w]) => distanceTo(f, x, z) - w > ZONE0_M);
      const gapM = gapFt * FT;
      let close = 0;
      for (let i = 0; i < near.length; i++) {
        for (let j = i + 1; j < near.length; j++) {
          const [xi, zi, , wi] = near[i];
          const [xj, zj, , wj] = near[j];
          if (Math.hypot(xi - xj, zi - zj) - wi - wj < gapM) {
            close++;
            break;
          }
        }
      }
      const z1 = crownIn(ZONE1_M).length - crownIn(ZONE0_M).length;
      items.push({
        id: "spacing",
        label: `Crowns ${gapFt} ft apart out to 100 ft`,
        status: close === 0 ? "pass" : close <= 3 ? "watch" : "fail",
        found:
          `${near.length} mapped tree${near.length === 1 ? "" : "s"} in zones 1–2 (${z1} within 30 ft); ` +
          (close
            ? `${close} stand${close === 1 ? "s" : ""} closer than ${gapFt} ft to another crown`
            : "every crown is spaced"),
        fix: close
          ? `Thin to ${gapFt} ft between crowns${slopePct != null ? ` (the ground averages ${slopePct.toFixed(0)}% here)` : ""}; limb trees up 6–10 ft.`
          : "",
        source: "CAL FIRE",
      });
    }

    // Outbuildings within 30 ft.
    const others = all.filter((_, i) => i !== k).map((o) => between(f, o));
    const close30 = others.filter((d) => d < ZONE1_M);
    if (others.length) {
      items.push({
        id: "outbuildings",
        label: "Other buildings out of the 30 ft zone",
        status: close30.length ? "watch" : "pass",
        found: close30.length
          ? `${close30.length} building${close30.length === 1 ? "" : "s"} within 30 ft (nearest ${Math.round(Math.min(...close30) / FT)} ft)`
          : `nearest other building ${Math.round(Math.min(...others) / FT)} ft away`,
        fix: close30.length
          ? "Move sheds and barns past 30 ft, or build them to the same standard as the house."
          : "",
        source: "NFPA Firewise",
      });
    }

    // What the app can't see.
    items.push({
      id: "vents",
      label: "Vents, gutters, eaves",
      status: "check",
      found: "not modelled",
      fix: "1/8 in metal mesh on vents, noncombustible gutters kept clear, a 6 in noncombustible strip at the base of the walls.",
      source: "IBHS",
    });

    const counts = { pass: 0, watch: 0, fail: 0, check: 0 };
    for (const it of items) counts[it.status]++;
    return { name: b.name, items, gapFt, slopePct, counts };
  });
}
