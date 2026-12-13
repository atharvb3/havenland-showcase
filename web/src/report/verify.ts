import type { Site } from "../api/types";
import { inUS, keeper } from "../parcel/source";

/**
 * "Verify in person": what only a visit, a survey or a call can settle, worded for the site's
 * state where it's known. Water law differs most: western states mostly follow prior
 * appropriation, eastern states riparian rules, and some recognize both. The wording names the
 * state's general doctrine only; the state's water agency has the specifics.
 */

export type Doctrine = "prior" | "mixed" | "riparian";

// Surface-water doctrine, as water-law references commonly group the states. States with a
// system of their own (Hawaii, Louisiana, Mississippi) get the general wording.
const PRIOR = ["AK", "AZ", "CO", "ID", "MT", "NV", "NM", "UT", "WY"];
const MIXED = ["CA", "KS", "NE", "ND", "OK", "OR", "SD", "TX", "WA"];
const RIPARIAN = [
  "AL",
  "AR",
  "CT",
  "DE",
  "FL",
  "GA",
  "IL",
  "IN",
  "IA",
  "KY",
  "ME",
  "MD",
  "MA",
  "MI",
  "MN",
  "MO",
  "NH",
  "NJ",
  "NY",
  "NC",
  "OH",
  "PA",
  "RI",
  "SC",
  "TN",
  "VT",
  "VA",
  "WV",
  "WI",
];

export const STATE_NAMES: Record<string, string> = {
  AL: "Alabama",
  AK: "Alaska",
  AZ: "Arizona",
  AR: "Arkansas",
  CA: "California",
  CO: "Colorado",
  CT: "Connecticut",
  DE: "Delaware",
  FL: "Florida",
  GA: "Georgia",
  HI: "Hawaii",
  ID: "Idaho",
  IL: "Illinois",
  IN: "Indiana",
  IA: "Iowa",
  KS: "Kansas",
  KY: "Kentucky",
  LA: "Louisiana",
  ME: "Maine",
  MD: "Maryland",
  MA: "Massachusetts",
  MI: "Michigan",
  MN: "Minnesota",
  MS: "Mississippi",
  MO: "Missouri",
  MT: "Montana",
  NE: "Nebraska",
  NV: "Nevada",
  NH: "New Hampshire",
  NJ: "New Jersey",
  NM: "New Mexico",
  NY: "New York",
  NC: "North Carolina",
  ND: "North Dakota",
  OH: "Ohio",
  OK: "Oklahoma",
  OR: "Oregon",
  PA: "Pennsylvania",
  RI: "Rhode Island",
  SC: "South Carolina",
  SD: "South Dakota",
  TN: "Tennessee",
  TX: "Texas",
  UT: "Utah",
  VT: "Vermont",
  VA: "Virginia",
  WA: "Washington",
  WV: "West Virginia",
  WI: "Wisconsin",
  WY: "Wyoming",
};

export function doctrineOf(state: string): Doctrine | null {
  if (PRIOR.includes(state)) return "prior";
  if (MIXED.includes(state)) return "mixed";
  if (RIPARIAN.includes(state)) return "riparian";
  return null;
}

export interface SiteState {
  code: string;
  name: string;
  /** "parcel": the county's parcel record says so; "town": the nearest town is there. */
  from: "parcel" | "town";
}

/**
 * The site's state: from its county parcel record when it has one; otherwise the nearest town's
 * (GeoNames "Williamson, AZ"), which near a state line can be the neighbor's, and is said so.
 */
export function siteState(
  parcelState: string | null | undefined,
  town: string | null | undefined,
): SiteState | null {
  const fromParcel = parcelState?.trim().toUpperCase();
  if (fromParcel && STATE_NAMES[fromParcel]) {
    return { code: fromParcel, name: STATE_NAMES[fromParcel], from: "parcel" };
  }
  const code = town ? /,\s*([A-Z]{2})\s*$/.exec(town)?.[1] : undefined;
  if (code && STATE_NAMES[code]) return { code, name: STATE_NAMES[code], from: "town" };
  return null;
}

const ASK =
  "Ask the seller which water rights and well permits come with the land, and confirm them with the state water agency.";

/** The water-rights line, for the site's state where it's known. */
export function waterRights(state: SiteState | null): {
  text: string;
  term: "prior_appropriation" | "riparian" | null;
} {
  if (!state) {
    return {
      text: `Western states mostly follow prior appropriation (a water right can be separate from the land); eastern states mostly follow riparian rules. ${ASK}`,
      term: null,
    };
  }
  const where = state.from === "parcel" ? state.name : `${state.name} (going by the nearest town)`;
  switch (doctrineOf(state.code)) {
    case "prior":
      return {
        text: `${where} generally follows prior appropriation for surface water, “first in time, first in right”: a water right can be separate from the land. ${ASK} Groundwater often has its own rules.`,
        term: "prior_appropriation",
      };
    case "mixed":
      return {
        text: `${where} recognizes both riparian and prior-appropriation water rights. ${ASK} Groundwater often has its own rules.`,
        term: "prior_appropriation",
      };
    case "riparian":
      return {
        text: `${where} generally follows riparian rules: land along a stream or lake may make reasonable use of it, and large withdrawals may need a state permit. Ask about well permits, and check with the state water agency.`,
        term: "riparian",
      };
    default:
      return {
        text: `${where} has water law of its own. ${ASK}`,
        term: null,
      };
  }
}

export interface VerifyItem {
  key: string;
  text: string;
  term?: "prior_appropriation" | "riparian" | "zoning" | null;
}

/** The "Verify in person" list for a site (or an unsaved point: site null). */
export function verifyItems(site: Site | null, town: string | null | undefined): VerifyItem[] {
  const src = site?.parcel_source ?? null;
  // Abroad, US water doctrines don't apply (and Western Australia's WA isn't Washington).
  const water =
    src && !inUS(src)
      ? {
          text: "Taking water from a well, spring or stream usually needs a permit or licence from the country's or region's water authority. Ask the seller what comes with the land, and confirm it with that authority.",
          term: null,
        }
      : waterRights(siteState(src?.state, town));
  const boundaries = !site?.parcel
    ? "There's no parcel outline yet: the true lines come from a survey and a title search."
    : src
      ? `The outline is ${keeper(src)}'s mapped parcel, not a survey: find the survey pins, and get a title search for easements and access.`
      : "The outline was drawn in Havenland, not surveyed: find the survey pins, and get a title search for easements and access.";
  return [
    { key: "Water rights", text: water.text, term: water.term },
    {
      key: "Zoning",
      text: src?.zoning
        ? `The county lists zoning ${src.zoning}. Ask the county planning office what it allows: minimum lot size, how many dwellings, setbacks.`
        : "Minimum lot size, and whether several dwellings are allowed: ask the county planning office.",
      term: "zoning",
    },
    { key: "Septic", text: "Soil data hints at suitability; only a percolation test decides it." },
    {
      key: "Access",
      text: "Year-round road access, recorded easements, and who maintains the road.",
    },
    {
      key: "Hazards on the ground",
      text: "Flood maps and wildfire models are regional. Walk the drainage, look for flood debris, and check defensible space.",
    },
    { key: "Boundaries", text: boundaries },
  ];
}
