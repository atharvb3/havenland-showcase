import type { Block } from "../api/types";
import type { LandEdit } from "../terrain/edits";
import { allRooms } from "./plan";
import { plumbed, type SetbackCheck } from "./setbacks";
import type { Systems } from "./systems";
import type { ZoningCheck } from "./zoningCheck";

/**
 * Improve this place: what the layout still needs, and what the app's own checks say would make
 * it work better, as a short list in order (needed, then recommended, then worth considering).
 * Each item says why (from the check or the measurement behind it) and how, with the app's own
 * tool for it. Nothing is priced here, and no value is put on a sale price: the builder package
 * carries the quantities, and the takeoff's rough cost where it has one.
 */

export type Level = "needed" | "recommended" | "consider";

export interface Improvement {
  id: string;
  level: Level;
  title: string;
  why: string;
  how: string;
}

export interface ImproveInput {
  blocks: Block[];
  edits: readonly LandEdit[];
  /** The water and power balance (building/systems.ts); null when it couldn't be worked out. */
  systems: Systems | null;
  setbacks: SetbackCheck[] | null;
  zoning: ZoningCheck[] | null;
  /** Bare ground the land edits leave, m² (earthworks), when known. */
  bareM2?: number | null;
}

const ORDER: Record<Level, number> = { needed: 0, recommended: 1, consider: 2 };
const pct = (v: number) => `${Math.round(v * 100)}%`;

export function improvements(input: ImproveInput): Improvement[] {
  const { blocks, edits, systems: s } = input;
  const out: Improvement[] = [];
  const homes = blocks.filter(
    (b) =>
      !b.existing &&
      !!b.plan &&
      (b.type === "house" || b.type === "cabin" || allRooms(b.plan).some((r) => r.type === "bedroom")),
  );
  const has = (t: Block["type"]) => blocks.some((b) => b.type === t);

  if (!homes.length) {
    out.push({
      id: "home",
      level: "needed",
      title: "A place to live",
      why: "No house or cabin is placed yet.",
      how: "Analyze → Homestead siting finds the best spots and places one; or add a House block.",
    });
  }
  if (blocks.some((b) => !b.existing && plumbed(b)) && !has("septic")) {
    out.push({
      id: "septic",
      level: "needed",
      title: "A septic system",
      why: "A building has a kitchen or bath and nothing takes its wastewater.",
      how: "Analyze → Septic siting shows where a drain field fits and places it downhill. The county decides after a perc test.",
    });
  }
  if (homes.length && !has("well") && !has("tank") && !has("cistern")) {
    out.push({
      id: "water",
      level: "needed",
      title: "A water source",
      why: "No well, tank or cistern is placed.",
      how: "Homestead siting → Well (kept 100 ft from drain fields, uphill of them); or tanks fed by the roofs.",
    });
  } else if (s && s.waterCoverage != null && s.waterCoverage < 1 && !has("well")) {
    out.push({
      id: "water-more",
      level: "recommended",
      title: "More water",
      why: `The roofs catch about ${pct(s.waterCoverage)} of what ${s.people} ${s.people === 1 ? "person uses" : "people use"} in a year, and there's no well.`,
      how: "Add a well (Homestead siting → Well), more roof over tanks, or a cistern.",
    });
  }
  if (s && s.storageDays != null && s.storageDays < 30 && (has("tank") || has("cistern"))) {
    out.push({
      id: "storage",
      level: "consider",
      title: "Storage for dry spells",
      why: `Full tanks last about ${Math.round(s.storageDays)} days with no rain.`,
      how: "Year round (Systems) shows the driest months; add tanks or a buried cistern.",
    });
  }
  if (homes.length && s) {
    if (s.solarKw === 0 && s.demandKwhYear > 0) {
      out.push({
        id: "solar",
        level: "consider",
        title: "Solar",
        why: `The homes use about ${Math.round(s.demandKwhYear).toLocaleString("en-US")} kWh a year (EIA RECS by household size) and no solar is placed.`,
        how: "Homestead siting → Solar row finds sunny, south-facing ground near the house.",
      });
    } else if (s.solarCoverage != null && s.solarCoverage < 0.75) {
      out.push({
        id: "solar-more",
        level: "consider",
        title: "More solar",
        why: `The solar placed makes about ${pct(s.solarCoverage)} of the homes' use in a year (PVWatts).`,
        how: "Add solar rows, or panels on the roofs (the designer's Roof solar).",
      });
    }
  }
  if (homes.length && !edits.some((e) => e.type === "drive") && !has("driveway")) {
    out.push({
      id: "drive",
      level: "recommended",
      title: "A driveway",
      why: "Nothing connects the house to a road yet.",
      how: "Land tools → Grade a driveway (it reports grade, cut and fill, and drainage crossings), or Edit with AI: \"a driveway from the road to the house\".",
    });
  }
  for (const c of input.setbacks ?? []) {
    if (c.status === "pass") continue;
    out.push({
      id: `setback-${c.id}`,
      level: c.status === "fail" ? "needed" : "recommended",
      title: c.label,
      why: `${c.value}. ${c.rule}`,
      how: "Move the block (drag it, or the siting maps' Move it here).",
    });
  }
  for (const c of input.zoning ?? []) {
    if (c.status === "pass" || c.status === "unknown") continue;
    out.push({
      id: `zoning-${c.id}`,
      level: c.status === "fail" ? "needed" : "recommended",
      title: c.label,
      why: c.found + (c.rule ? ` (${c.rule.cite.section}, p. ${c.rule.cite.page})` : ""),
      how: c.id.startsWith("setback") || c.id === "spacing" ? "Move the building." : c.id === "grading" ? "Phase the work, or check the permit's exemptions." : "Change the design in the designer.",
    });
  }
  // Community scale (federal rules, eCFR as of 2026-10-01): a Haven of several households
  // crosses lines a single homestead never does.
  const plumbedHomes = homes.filter((b) => plumbed(b)).length;
  const people = s?.people ?? 0;
  if (homes.length >= 15 || people >= 25) {
    out.push({
      id: "public-water",
      level: "needed",
      title: "A public water system",
      why: `${homes.length} homes and about ${people} people: a water system with at least fifteen service connections, or regularly serving at least twenty-five people at least 60 days a year, is a public water system (40 CFR 141.2); with year-round residents, a community water system.`,
      how: "Talk to the state's drinking water program early: a public system needs its approval, regular testing and a certified operator. Separate wells for each home avoid it.",
    });
  }
  const septics = blocks.filter((b) => b.type === "septic").length;
  if (plumbedHomes >= 2 && septics >= 1 && septics < plumbedHomes) {
    out.push({
      id: "shared-septic",
      level: "recommended",
      title: "Shared septic is an injection well",
      why: `${plumbedHomes} homes with plumbing and ${septics} septic system${septics === 1 ? "" : "s"}: a septic system taking waste from a multiple dwelling or community is a Class V underground injection well; only single-family systems are exempt (40 CFR 144.81(9)).`,
      how: "Give each home its own septic system, or register the shared one with the state's (or EPA's) underground injection control program.",
    });
  }
  if (input.bareM2 != null && input.bareM2 > 50) {
    out.push({
      id: "cover",
      level: "recommended",
      title: "Cover bare ground",
      why: `The land edits leave about ${Math.round(input.bareM2 * 10.7639).toLocaleString("en-US")} ft² bare.`,
      how: "Choose seed or mulch for each edit's ground cover (Earthworks), and silt fence on the downhill edges.",
    });
  }
  return out.sort((a, b) => ORDER[a.level] - ORDER[b.level]);
} // prettier-ignore
