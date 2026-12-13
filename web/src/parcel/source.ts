import type { ParcelSource } from "../api/types";

type Where = Pick<ParcelSource, "county" | "state" | "country">;

/** A US county's record, or a national (or state) cadastre's abroad. Saved before 2026-10-27,
 * a record has no country: those are all US. */
export function inUS(s: Pick<ParcelSource, "country">): boolean {
  return (s.country ?? "US") === "US";
}

/** "France", from the ISO code (the code itself where the browser has no name for it). */
export function countryName(code: string): string {
  try {
    return new Intl.DisplayNames(["en"], { type: "region" }).of(code) ?? code;
  } catch {
    return code;
  }
}

/** "Gallatin County parcel 0612…", "Vermont parcel …" where parcels are kept by town, or
 * "Sarlat-la-Canéda, France parcel 24520000AB0123" abroad. */
export function parcelTitle(s: Where & Pick<ParcelSource, "parcel_id">): string {
  const where = inUS(s)
    ? s.county
      ? `${s.county} County`
      : (STATE_NAMES[s.state] ?? s.state)
    : [s.county, countryName(s.country!)].filter(Boolean).join(", ");
  return `${where} parcel ${s.parcel_id ?? "(no number)"}`;
}

/** Who keeps the record: "the county" in the US, "the cadastre" elsewhere. */
export function keeper(s: Pick<ParcelSource, "country">): string {
  return inUS(s) ? "the county" : "the cadastre";
}

/** A recorded acreage as the record gives it, to 0.00001 acre at most (no float tails). */
export function recordAcres(v: number): string {
  return v.toLocaleString("en-US", { maximumFractionDigits: 5 });
}

/** Where its area comes from: "the assessor's roll" in the US, "the land register" elsewhere. */
export function areaRecord(s: Pick<ParcelSource, "country">): string {
  return inUS(s) ? "the assessor's roll" : "the land register";
}

/** The coverage list grouped for reading: "the US (Arkansas, …, and counties in AZ, CA);
 * abroad, France, Queensland, Australia, …". */
export function coverageText(rows: { covers: string; state?: string; country?: string }[]): string {
  const us = rows.filter((r) => inUS(r));
  const local = new Set(
    us
      .filter((r) => / (County|Borough), /.test(r.covers))
      .map((r) => r.state ?? r.covers.slice(-2)),
  );
  const states = [
    ...new Set(us.filter((r) => !local.has(r.state ?? "")).map((r) => r.covers.split(" (")[0])),
  ].sort();
  if (local.size) states.push(`counties in ${[...local].sort().join(", ")}`);
  const abroad = [...new Set(rows.filter((r) => !inUS(r)).map((r) => r.covers))].sort();
  return [
    states.length ? `the US (${states.join(", ")})` : "",
    abroad.length ? `abroad, ${abroad.join(", ")}` : "",
  ]
    .filter(Boolean)
    .join("; ");
}

const STATE_NAMES: Record<string, string> = {
  AZ: "Arizona",
  AR: "Arkansas",
  CO: "Colorado",
  ID: "Idaho",
  IN: "Indiana",
  MT: "Montana",
  NC: "North Carolina",
  TN: "Tennessee",
  UT: "Utah",
  VT: "Vermont",
  WA: "Washington",
  WI: "Wisconsin",
};

/** Two parcels' records as one, for a boundary joined from both: their numbers and assessor
 * acres added up (unknown if either is), what they share kept, the rest listed. */
export function mergeSources(a: ParcelSource, b: ParcelSource): ParcelSource {
  const both = (x: string | null | undefined, y: string | null | undefined, sep: string) =>
    x && y && x !== y ? `${x}${sep}${y}` : (x ?? y ?? null);
  const same = <T>(x: T, y: T) => (x === y ? x : null);
  return {
    parcel_id: both(a.parcel_id, b.parcel_id, " + "),
    county: same(a.county, b.county) ?? a.county,
    state: a.state,
    ...(a.country ? { country: a.country } : {}),
    acres_assessor:
      a.acres_assessor != null && b.acres_assessor != null
        ? Math.round((a.acres_assessor + b.acres_assessor) * 1000) / 1000
        : null,
    legal: both(a.legal, b.legal, " | ")?.slice(0, 400) ?? null,
    zoning: both(a.zoning, b.zoning, " / "),
    land_use: same(a.land_use ?? null, b.land_use ?? null),
    record_url: a.record_url ?? null,
    source: both(a.source, b.source, " · ") ?? a.source,
    retrieved_at: a.retrieved_at > b.retrieved_at ? a.retrieved_at : b.retrieved_at,
  };
}
