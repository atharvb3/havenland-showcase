import type {
  Discipline,
  ListingKind,
  ListingStatus,
  MarketListing,
  Person,
  ProfileType,
} from "../api/types";

export const TYPE_LABEL: Record<ProfileType, string> = {
  builder: "Builder",
  agent: "Real estate agent",
  regular: "Buyer / seller",
  designer: "Designer",
  supplier: "Supplier",
};

export const DISCIPLINE_LABEL: Record<Discipline, string> = {
  architect: "Architect",
  designer: "Building designer",
  engineer: "Engineer",
};

export const KIND_LABEL: Record<ListingKind, string> = {
  land: "Land",
  home: "Home",
  land_with_plans: "Land with Havenland plans",
};

export const STATUS_LABEL: Record<ListingStatus, string> = {
  active: "For sale",
  pending: "Under contract",
  sold: "Sold",
  withdrawn: "Withdrawn",
};

/** A stored time (UTC) as a date in the viewer's time zone: "Oct 31, 2026". */
export function localDate(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? iso.slice(0, 10)
    : d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

/** A stored time as the viewer's local date and time: "Oct 31, 5:42 PM". */
export function localTime(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? iso.slice(0, 16).replace("T", " ")
    : d.toLocaleString("en-US", {
        month: "short",
        day: "numeric",
        hour: "numeric",
        minute: "2-digit",
      });
}

/** "$129,000", or "Price on request" when the lister gave none. */
export function price(usd: number | null): string {
  return usd == null ? "Price on request" : `$${usd.toLocaleString("en-US")}`;
}

/** "$129k", "$1.2M", "$850": a price short enough for a map pin. */
export function shortPrice(usd: number): string {
  if (usd >= 1_000_000) return `$${(usd / 1_000_000).toFixed(usd % 1_000_000 ? 1 : 0)}M`;
  if (usd >= 1000) return `$${Math.round(usd / 1000)}k`;
  return `$${usd}`;
}

/** "$3,583 an acre" from the lister's price and acres, or null when either is missing. */
export function perAcre(l: Pick<MarketListing, "price_usd" | "acres">): string | null {
  if (l.price_usd == null || !l.acres) return null;
  return `$${Math.round(l.price_usd / l.acres).toLocaleString("en-US")} an acre`;
}

/** "36 acres", "5.2 acres", "1 acre". */
export function acres(a: number | null): string | null {
  if (a == null) return null;
  const t = a.toLocaleString("en-US", { maximumFractionDigits: a < 10 ? 2 : 1 });
  return `${t} acre${a === 1 ? "" : "s"}`;
}

/** What a person does, in a line: trades, a brokerage, a designer's discipline and services, a
 * supplier's goods, or what a buyer or seller is here for. */
export function personLine(p: Person): string {
  const firm = p.firm && p.firm !== p.name ? p.firm : null;
  if (p.type === "builder") return p.trades.join(" · ") || "Builder";
  if (p.type === "designer") {
    const who = `${DISCIPLINE_LABEL[p.discipline ?? "designer"]}${firm ? ` with ${firm}` : ""}`;
    return [who, ...p.trades].join(" · ");
  }
  if (p.type === "supplier") {
    const what = [firm, ...p.trades].filter(Boolean).join(" · ") || "Supplier";
    return p.delivers ? `${what} · delivers` : what;
  }
  if (p.type === "agent") return p.brokerage ? `Agent with ${p.brokerage}` : "Real estate agent";
  return p.interests.length ? `Here for ${p.interests.join(", ")}` : "Buyer / seller";
}

/** A change to a price: "+$9,400", "−$6,000", "$0". */
export function signedUsd(usd: number): string {
  const n = `$${Math.abs(usd).toLocaleString("en-US")}`;
  return usd > 0 ? `+${n}` : usd < 0 ? `−${n}` : n;
}

/** A change to the schedule: "+5 days", "−1 day", or null for none. */
export function signedDays(days: number): string | null {
  if (!days) return null;
  return `${days > 0 ? "+" : "−"}${Math.abs(days)} day${Math.abs(days) === 1 ? "" : "s"}`;
}

/** How far along a build is: done stages of all stages. */
export function progress(stages: { status: string }[]): { done: number; total: number } {
  return { done: stages.filter((s) => s.status === "done").length, total: stages.length };
}
