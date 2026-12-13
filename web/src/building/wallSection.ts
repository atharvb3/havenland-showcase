import { eaveHeight, FLOOR_DEPTH, levelElevation, storeys, type BuildingPlan } from "./plan";

/**
 * A typical exterior wall section, footing to roof, for the packet's A-3xx sheet: the wall the
 * plans draw 200 mm thick, built up as a common light-frame assembly (outside in: lap siding on
 * a ¾ in rainscreen, 7/16 in sheathing, 2×6 studs with cavity insulation, ½ in gypsum), on the
 * plan's own heights: its storeys, wall height and floor depth, its roof's pitch and overhang,
 * its basement if it has one. The foundation follows the IRC minimums the notes cite; where a
 * size is the designer's or the building department's (footing width, insulation depth), it's
 * drawn to show its place and the notes say so.
 *
 * Frame: x in metres from the outside face of the siding, into the building; y up from the
 * ground floor's finished floor. The outside is to the left (x < 0).
 */

export type Pt = [number, number];

/** Layer thicknesses, m: outside in, and the framing. */
export const ASSEMBLY = {
  siding: 0.016,
  rainscreen: 0.019,
  sheathing: 0.011,
  stud: 0.14,
  gypsum: 0.013,
  plate: 0.038,
  bottomChord: 0.089,
  topChord: 0.14,
  roofDeck: 0.016,
  roofing: 0.01,
  fascia: 0.14,
} as const;

/** IRC minimums the foundation is drawn to, m. */
export const FOUNDATION = {
  /** R404.1.6: the foundation's top at least 6 in above finished grade. */
  aboveGrade: 0.152,
  /** R403.1.4: footings at least 12 in below undisturbed ground. */
  belowGrade: 0.305,
  /** R403.1.1: footings at least 6 in thick. */
  footingThick: 0.152,
  /** Drawn to show its place; Table R403.1(1) sizes it. */
  footingWide: 0.406,
  /** R404.1: an 8 in concrete wall. */
  wall: 0.203,
  /** R506.1 slab, R506.2.2 base. */
  slab: 0.089,
  base: 0.102,
  /** R403.1.6: anchor bolts embedded at least 7 in. */
  boltEmbed: 0.178,
  /** Ceiling insulation, drawn to show its place (its R-value is the energy code's). */
  insulationDrawn: 0.3,
} as const;

export type PartKind =
  | "concrete"
  | "gravel"
  | "earth"
  | "wood"
  | "insulation"
  | "gypsum"
  | "sheathing"
  | "siding"
  | "roofing";

export interface Part {
  kind: PartKind;
  pts: Pt[];
}

export interface WallSection {
  parts: Part[];
  /** Thin lines: the vapour retarder under the slab, the water-resistive barrier, damp-proofing. */
  lines: { kind: "vapor" | "wrb" | "damp"; pts: Pt[] }[];
  bolt: { x: number; y0: number; y1: number };
  /** The footing drain beside a basement's footing (R405.1). */
  drain: Pt | null;
  grade: number;
  levels: { y: number; label: string }[];
  /** Where each keynote's leader points. */
  anchors: Record<string, Pt>;
  bounds: { x0: number; x1: number; y0: number; y1: number };
}

const rect = (x0: number, y0: number, x1: number, y1: number): Pt[] => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]]; // prettier-ignore

/** How far into the building the section is drawn, m (it ends at a break line). */
export const SECTION_INTO = 1.2;

export function wallSection(plan: BuildingPlan): WallSection {
  const A = ASSEMBLY;
  const F = FOUNDATION;
  const parts: Part[] = [];
  const lines: WallSection["lines"] = [];
  const anchors: Record<string, Pt> = {};
  const xIn = SECTION_INTO;
  // The layers' faces, outside in.
  const xSheath = A.siding + A.rainscreen;
  const xStud = xSheath + A.sheathing;
  const xGyp = xStud + A.stud;
  const xFace = xGyp + A.gypsum;
  const H = plan.wall_height;
  const n = storeys(plan);
  const basement = plan.basement?.depth ?? null;

  // Foundation: its outside face flush with the sheathing's.
  const fx0 = xSheath;
  const fx1 = fx0 + F.wall;
  const top = basement == null ? 0 : -(FLOOR_DEPTH + A.plate);
  const grade = top - F.aboveGrade;
  const floorUnder = basement == null ? null : grade - basement; // the basement's floor
  const footTop = floorUnder == null ? grade - F.belowGrade + F.footingThick : floorUnder - F.slab;
  const footBot = footTop - F.footingThick;
  const fc = (fx0 + fx1) / 2;
  parts.push({ kind: "earth", pts: rect(-0.6, footBot - 0.15, fx0, grade) });
  parts.push({ kind: "concrete", pts: rect(fc - F.footingWide / 2, footBot, fc + F.footingWide / 2, footTop) });
  parts.push({ kind: "concrete", pts: rect(fx0, footTop, fx1, top) });
  anchors.footing = [fc + F.footingWide / 2 - 0.05, (footBot + footTop) / 2];
  anchors.foundation = [fx0 + 0.05, (footTop + top) / 2];
  // The slab: on the ground (inside the stem wall), or the basement's floor.
  const slabTop = floorUnder ?? 0;
  parts.push({ kind: "concrete", pts: rect(fx1, slabTop - F.slab, xIn, slabTop) });
  parts.push({ kind: "gravel", pts: rect(fx1, slabTop - F.slab - F.base, xIn, slabTop - F.slab) });
  lines.push({ kind: "vapor", pts: [[fx1, slabTop - F.slab], [xIn, slabTop - F.slab]] });
  anchors.slab = [xIn - 0.25, slabTop - F.slab / 2];
  let drain: Pt | null = null;
  if (floorUnder != null) {
    lines.push({ kind: "damp", pts: [[fx0 - 0.004, grade], [fx0 - 0.004, footTop]] });
    drain = [fc - F.footingWide / 2 - 0.06, footBot + 0.06];
    anchors.damp = [fx0 - 0.004, (grade + footTop) / 2];
    anchors.drain = drain;
  }

  // Sill plate, pressure treated, on the foundation, with its anchor bolt.
  parts.push({ kind: "wood", pts: rect(xStud, top, xGyp, top + A.plate) });
  anchors.sill = [xGyp - 0.02, top + A.plate / 2];
  const bolt = { x: (xStud + xGyp) / 2, y0: top - F.boltEmbed, y1: top + A.plate + 0.02 };

  // Over a basement, the ground floor's framing sits on the sill.
  if (basement != null) {
    parts.push({ kind: "wood", pts: rect(xStud, top + A.plate, xStud + A.plate, 0) }); // rim
    parts.push({ kind: "wood", pts: rect(xStud + A.plate, top + A.plate, xIn, -0.019) }); // joists, cut
    parts.push({ kind: "sheathing", pts: rect(xStud, -0.019, xIn, 0) }); // subfloor
    anchors.floor0 = [xIn - 0.3, (top + A.plate) / 2];
  }

  // Each storey's wall: plates, studs with cavity insulation, gypsum; floor framing between.
  const levels: WallSection["levels"] = [];
  for (let k = 0; k < n; k++) {
    const y0 = levelElevation(plan, k);
    const y1 = y0 + H;
    // On a slab the sill is the ground floor wall's bottom plate; elsewhere it has its own.
    const studBot = y0 + A.plate;
    if (!(k === 0 && basement == null)) parts.push({ kind: "wood", pts: rect(xStud, y0, xGyp, y0 + A.plate) });
    parts.push({ kind: "insulation", pts: rect(xStud, studBot, xGyp, y1 - 2 * A.plate) });
    parts.push({ kind: "wood", pts: rect(xStud, y1 - 2 * A.plate, xGyp, y1 - A.plate) });
    parts.push({ kind: "wood", pts: rect(xStud, y1 - A.plate, xGyp, y1) });
    parts.push({ kind: "gypsum", pts: rect(xGyp, y0, xFace, y1) });
    levels.push({ y: y0, label: n > 1 ? `${k === 0 ? "Ground floor" : `Floor ${k + 1}`}` : "Floor" });
    if (k === 0) anchors.wall = [(xStud + xGyp) / 2, y0 + H * 0.45];
    if (k === 0) anchors.plates = [xGyp - 0.02, y1 - A.plate];
    if (k < n - 1) {
      // Floor framing to the next storey: rim, joists cut, subfloor; the ceiling below.
      parts.push({ kind: "wood", pts: rect(xStud, y1, xStud + A.plate, y1 + FLOOR_DEPTH) });
      parts.push({ kind: "wood", pts: rect(xStud + A.plate, y1 + 0.016, xIn, y1 + FLOOR_DEPTH - 0.019) });
      parts.push({ kind: "sheathing", pts: rect(xStud, y1 + FLOOR_DEPTH - 0.019, xIn, y1 + FLOOR_DEPTH) });
      parts.push({ kind: "gypsum", pts: rect(xFace, y1, xIn, y1 + 0.016) });
      anchors.floor = [xIn - 0.3, y1 + FLOOR_DEPTH / 2];
    }
  }
  // The outside skin, full height: sheathing, the barrier, the rainscreen gap, siding.
  const eave = eaveHeight(plan);
  const skinBot = top - 0.05;
  parts.push({ kind: "sheathing", pts: rect(xSheath, skinBot + 0.05, xStud, eave) });
  lines.push({ kind: "wrb", pts: [[xSheath - 0.002, skinBot + 0.05], [xSheath - 0.002, eave]] });
  parts.push({ kind: "siding", pts: rect(0, skinBot, A.siding, eave - 0.05) });
  anchors.siding = [A.siding / 2, eave * 0.62];
  anchors.wrb = [xSheath - 0.002, eave * 0.78];

  // Roof at the eave: truss heel on the top plate, roofing, fascia and soffit, ceiling below.
  const p = plan.roof.type === "flat" ? 0 : (plan.roof.pitch_deg * Math.PI) / 180;
  const tan = Math.tan(p);
  const cos = Math.cos(p);
  const xe = -plan.roof.overhang;
  parts.push({ kind: "gypsum", pts: rect(xFace, eave - 0.016, xIn, eave) });
  parts.push({ kind: "wood", pts: rect(xStud, eave, xIn, eave + A.bottomChord) });
  // Lines along the slope: the top chord's underside passes over the plate's outside top corner.
  const base = eave + A.bottomChord;
  const under = (x: number) => base + (x - xStud) * tan;
  const band = (d0: number, d1: number, x0: number, x1: number): Pt[] => [
    [x0, under(x0) + d0 / cos], [x1, under(x1) + d0 / cos], [x1, under(x1) + d1 / cos], [x0, under(x0) + d1 / cos],
  ]; // prettier-ignore
  const chord = A.topChord;
  const deck = chord + A.roofDeck;
  const roofTop = deck + A.roofing;
  parts.push({ kind: "wood", pts: band(0, chord, xe + 0.019, xIn) });
  parts.push({ kind: "sheathing", pts: band(chord, deck, xe, xIn) });
  parts.push({ kind: "roofing", pts: band(deck, roofTop, xe - 0.01, xIn) });
  anchors.roof = [xIn - 0.35, under(xIn - 0.35) + (deck + roofTop) / 2 / cos];
  anchors.truss = [xIn - 0.55, under(xIn - 0.55) + chord / 2 / cos];
  // Fascia at the eave edge, the soffit back to the siding.
  const fasciaTop = under(xe) + chord / cos;
  parts.push({ kind: "wood", pts: rect(xe, fasciaTop - A.fascia, xe + 0.019, fasciaTop) });
  const soffitY = fasciaTop - A.fascia;
  if (xe < 0) parts.push({ kind: "sheathing", pts: rect(xe + 0.019, soffitY, 0, soffitY + 0.012) });
  anchors.soffit = [xe / 2, soffitY + 0.006];
  anchors.fascia = [xe + 0.01, fasciaTop - A.fascia / 2];
  // Ceiling insulation over the ceiling, up under the roof near the heel.
  const insTop = (x: number) => Math.min(base + FOUNDATION.insulationDrawn, under(x) - 0.02);
  const xs = [xStud + 0.02, (xStud + xIn) / 2, xIn];
  if (p > 0 || under(xIn) - base > 0.05) {
    parts.push({ kind: "insulation", pts: [[xStud + 0.02, base], [xIn, base], ...[...xs].reverse().map((x): Pt => [x, Math.max(base, insTop(x))])] });
    anchors.ceiling = [xIn - 0.15, base + Math.max(0.02, insTop(xIn - 0.15) - base) / 2];
  }
  levels.push({ y: eave, label: "Plate" });

  const yTop = under(xIn) + roofTop / cos + 0.05;
  return {
    parts,
    lines,
    bolt,
    drain,
    grade,
    levels,
    anchors,
    bounds: { x0: Math.min(xe, -0.6) - 0.05, x1: xIn, y0: footBot - 0.15, y1: yTop },
  };
} // prettier-ignore
