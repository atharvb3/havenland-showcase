import type { FitCheck, FitReport, FitStatus, ListingCheck } from "../api/types";

/**
 * The buyer's summary: what needs attention on a site, in plain words, each with what to ask or
 * do next. Built from the fit checks (no model writes it): fails first, then watches, then the
 * unknowns a buyer most needs answered. One check often appears under several uses (flood
 * under a home, solar and cabins); it's listed once, at its worst, naming the uses it affects.
 */

export type SummaryStatus = Exclude<FitStatus, "pass">;

export interface SummaryItem {
  /** The check's id, or "listing-<n>" for a listing note. */
  key: string;
  status: SummaryStatus | "ok";
  label: string;
  /** The check (the full FitCheck, for formatting its value) or null for a listing note. */
  check: FitCheck | null;
  /** The listing note's text, for listing items. */
  note?: string;
  nextStep: string | null;
  /** Titles of the uses where this check isn't a pass. */
  uses: string[];
}

export interface BuyerSummary {
  items: SummaryItem[];
  /** Unknown checks left out to keep the list short (they're all under How it fits). */
  moreUnknowns: number;
}

const RANK: Record<FitStatus, number> = { fail: 0, watch: 1, unknown: 2, pass: 3 };

/** Within a status, what a buyer should look at first: water, access and money before comfort. */
const PRIORITY = [
  "septic",
  "flood",
  "road",
  "groundwater",
  "wildfire",
  "buildable",
  "parcel",
  "slope",
  "rainfall",
  "growing",
  "flat_share",
  "farmland",
  "sun",
  "town",
];

/** The unknowns worth a line of their own; the rest are counted. */
const KEY_UNKNOWNS = ["road", "flood", "septic", "groundwater", "parcel", "wildfire"];

const order = (id: string) => {
  const i = PRIORITY.indexOf(id);
  return i < 0 ? PRIORITY.length : i;
};

/** "The listing's 10 acres match the assessor's 9.988." reads as good news; the rest don't. */
export const listingNoteOk = (note: string) => /\bacres match\b/.test(note);

/** The API's notes refer to the "+ Neighbouring parcel" button, which the UI spells the US way. */
export const usSpelling = (text: string) => text.replace(/Neighbour/g, "Neighbor");

export function buyerSummary(
  fit: FitReport | null | undefined,
  opts: { listing?: ListingCheck | null; maxUnknowns?: number; allUnknowns?: boolean } = {},
): BuyerSummary {
  const maxUnknowns = opts.maxUnknowns ?? 3;
  const worst = new Map<string, { check: FitCheck; uses: string[] }>();
  for (const u of fit?.uses ?? []) {
    for (const c of u.checks) {
      const seen = worst.get(c.id);
      if (!seen) {
        worst.set(c.id, { check: c, uses: c.status === "pass" ? [] : [u.title] });
        continue;
      }
      if (c.status !== "pass" && !seen.uses.includes(u.title)) seen.uses.push(u.title);
      if (RANK[c.status] < RANK[seen.check.status]) seen.check = c;
    }
  }
  const flagged = [...worst.values()]
    .filter((x) => x.check.status !== "pass")
    .sort(
      (a, b) =>
        RANK[a.check.status] - RANK[b.check.status] || order(a.check.id) - order(b.check.id),
    );
  const unknowns = flagged
    .filter((x) => x.check.status === "unknown")
    .sort((a, b) => keyRank(a.check.id) - keyRank(b.check.id));
  const keptUnknowns = opts.allUnknowns
    ? unknowns
    : unknowns.filter((x) => KEY_UNKNOWNS.includes(x.check.id)).slice(0, maxUnknowns);
  const items: SummaryItem[] = [
    ...flagged.filter((x) => x.check.status !== "unknown"),
    ...keptUnknowns,
  ].map(({ check, uses }) => ({
    key: check.id,
    status: check.status as SummaryStatus,
    label: check.label,
    check,
    nextStep: check.next_step ?? null,
    uses,
  }));

  const notes = opts.listing?.notes ?? [];
  const listingItems: SummaryItem[] = notes.map((n, i) => {
    const ok = listingNoteOk(n);
    return {
      key: `listing-${i}`,
      status: ok ? "ok" : "watch",
      label: "Listing acreage",
      check: null,
      note: usSpelling(n),
      nextStep: ok
        ? null
        : "Ask the listing agent exactly which parcels are for sale, and compare with the deed.",
      uses: [],
    };
  });
  // Listing problems sit with the watches; a listing that checks out goes last, as good news.
  const firstUnknown = items.findIndex((x) => x.status === "unknown");
  const at = firstUnknown < 0 ? items.length : firstUnknown;
  items.splice(at, 0, ...listingItems.filter((x) => x.status !== "ok"));
  items.push(...listingItems.filter((x) => x.status === "ok"));

  return { items, moreUnknowns: unknowns.length - keptUnknowns.length };
}

function keyRank(id: string): number {
  const i = KEY_UNKNOWNS.indexOf(id);
  return i < 0 ? KEY_UNKNOWNS.length : i;
}

/**
 * Questions to put to the realtor or seller: every watch, fail and unknown's next step, each
 * once (several checks can share one).
 */
export function realtorQuestions(
  fit: FitReport | null | undefined,
  listing?: ListingCheck | null,
): string[] {
  const { items } = buyerSummary(fit, { listing, allUnknowns: true });
  return [...new Set(items.flatMap((x) => (x.nextStep ? [x.nextStep] : [])))];
}

/** "2 to act on, 3 to check, 1 unknown": the summary's headline. */
export function summaryHeadline(s: BuyerSummary): string {
  const count = (st: SummaryItem["status"]) => s.items.filter((x) => x.status === st).length;
  const fails = count("fail");
  const watches = count("watch");
  const unknowns = count("unknown") + s.moreUnknowns;
  const parts = [
    fails && `${fails} to act on`,
    watches && `${watches} to check`,
    unknowns && `${unknowns} unknown`,
  ].filter(Boolean);
  return parts.length ? parts.join(" · ") : "Nothing flagged by the checks";
}
