import type { ParcelSearch } from "../api/types";

const countyName = (c: string) => (/\b(county|parish|borough)$/i.test(c) ? c : `${c} County`);

/**
 * What to say when a parcel-number search found nothing to show: that the state's layers can't
 * be searched by number at all, that the number belongs to another county than the one named,
 * or that it wasn't in the layers asked.
 */
export function searchMiss(
  r: ParcelSearch,
  state: string,
  number: string,
  county?: string | null,
): string {
  if (!r.searched.length) {
    return `No parcel layer Havenland reads in ${state} can be searched by number yet${
      r.not_searched.length ? ` (${r.not_searched.join("; ")} can only be looked up by point)` : ""
    }: drop a pin on the parcel and use Look up parcel, or search the address.`;
  }
  const other = r.elsewhere ?? [];
  if (county && other.length) {
    return `${number} isn't a ${countyName(county)} parcel in the layers Havenland reads. A parcel with that number is in ${list(other.map(countyName))}: search without the county to see it, or check the number against the tax bill.`;
  }
  return `${number} wasn't found in ${r.searched.length} layer${r.searched.length === 1 ? "" : "s"} for ${state}. Check the number against the tax bill, or search the address instead.`;
}

/** "A", "A and B", "A, B and C", or the first few and how many more. */
function list(names: string[], most = 3): string {
  const shown = names.slice(0, most);
  const more = names.length - shown.length;
  if (more > 0) return `${shown.join(", ")} and ${more} more`;
  return shown.length > 1 ? `${shown.slice(0, -1).join(", ")} and ${shown.at(-1)}` : shown[0];
}

/** The note after a found parcel when other counties hold the same number (only when no
 * county was named: one that was is already the pick). */
export function alsoIn(r: ParcelSearch, county?: string | null): string {
  const other = r.elsewhere ?? [];
  return other.length && !county
    ? ` The same number is also a parcel in ${list(other.map(countyName))}: add the county to pick one.`
    : "";
}
