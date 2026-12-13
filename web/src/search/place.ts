import type { Place } from "../api/types";

/** Kinds of result that are a spot to study (drop the pin), not an area to look around. */
const SPOT_KINDS = new Set([
  "coordinates",
  "house",
  "building",
  "road",
  "place",
  "farm",
  "address",
  "isolated_dwelling",
  "plot",
]);

/**
 * OpenStreetMap's road classes, which Nominatim gives as a result's kind when the search lands
 * on a street rather than a house: still a spot to study, not an area.
 */
const STREET_KINDS = new Set([
  "street",
  "highway",
  "motorway",
  "trunk",
  "primary",
  "secondary",
  "tertiary",
  "unclassified",
  "residential",
  "living_street",
  "service",
  "track",
  "road",
]);

/** Whether picking this result drops the pin and opens the Site Card (or only flies there). */
export function isSpot(p: Pick<Place, "kind" | "match">): boolean {
  // A typed street address is always a spot, matched or not: the buyer wants that land.
  if (p.match) return true;
  return !!p.kind && (SPOT_KINDS.has(p.kind) || STREET_KINDS.has(p.kind));
}

/** The words for the search box once a result is picked. */
export function shortLabel(p: Pick<Place, "kind" | "name" | "label">): string {
  return p.kind === "coordinates" ? p.name : p.label.split(",").slice(0, 2).join(",");
}

/**
 * A name for the site, carried into "Name this site" so saving keeps the address the buyer
 * searched for. An approximate result is named for where it is not: "Near 1800 Old Hwy 100…".
 * Coordinates get no name (the default names them).
 */
export function siteNameFor(p: Place, query: string): string | null {
  if (p.kind === "coordinates") return null;
  const q = query.trim().replace(/\s+/g, " ");
  // The house's own point (a county address point, the Census match): the address as typed.
  const house = p.kind === "address" || p.kind === "house";
  if (q && (p.match === "exact" || (p.match == null && house && /^\d/.test(q)))) {
    return q.slice(0, 120);
  }
  if (p.match === "approximate" && q) return `Near ${q}`.slice(0, 120);
  return shortLabel(p).slice(0, 120);
}
