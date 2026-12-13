import type { SoilFrost, SoilFrostStation, SoilFrostWinter } from "../api/types";

/**
 * Measured soil freezing (api/app/adapters/soil_frost.py) for the site card. A station counts only
 * near the site's height: within this many metres. Snow-covered mountain stations sit at 32 °F
 * under the snow all winter, and a valley a thousand feet below freezes differently.
 */
export const MAX_RISE_M = 300;

export type Picked =
  { station: SoilFrostStation; rise_m: number | null } | { station: null; reason: string };

/** The nearest station within MAX_RISE_M of the site's height; with the height unknown, the
 * nearest, said so. */
export function pickStation(sf: SoilFrost, siteElevationM: number | null): Picked {
  if (!sf.stations.length) return { station: null, reason: "No NRCS soil-temperature station within 50 km" };
  if (siteElevationM == null) return { station: sf.stations[0], rise_m: null };
  for (const s of sf.stations) {
    if (s.elevation_m == null) continue;
    const rise = s.elevation_m - siteElevationM;
    if (Math.abs(rise) <= MAX_RISE_M) return { station: s, rise_m: rise };
  }
  const s = sf.stations[0];
  const rise = s.elevation_m == null ? null : s.elevation_m - siteElevationM;
  return {
    station: null,
    reason:
      rise == null
        ? `The nearest station (${s.name}) has no height on record`
        : `The nearest station, ${s.name} (${Math.round(s.distance_km)} km), sits ${feet(Math.abs(rise))} ${rise > 0 ? "higher" : "lower"} than the site`,
  };
} // prettier-ignore

export function feet(m: number): string {
  return `${Math.round(m * 3.28084).toLocaleString()} ft`;
}

/** "8 to 20 in", "40+ in", "none at 2 in": how deep, short, for a list of winters. */
export function bracketWords(w: Pick<SoilFrostWinter, "frozen_to_in" | "not_to_in">): string {
  if (w.frozen_to_in == null) return `none at ${w.not_to_in} in`;
  if (w.not_to_in == null) return `${w.frozen_to_in}+ in`;
  return `${w.frozen_to_in} to ${w.not_to_in} in`;
}

/** The same as a sentence: "Below 32 °F to between 8 and 20 in". */
export function bracketSentence(w: Pick<SoilFrostWinter, "frozen_to_in" | "not_to_in">): string {
  if (w.frozen_to_in == null) return `Not below 32 °F even at ${w.not_to_in} in`;
  if (w.not_to_in == null) return `Below 32 °F to ${w.frozen_to_in} in or deeper`;
  return `Below 32 °F to between ${w.frozen_to_in} and ${w.not_to_in} in`;
}

export interface Bracket {
  words: string;
  frozen_to_in: number | null;
  not_to_in: number | null;
  winters: number[];
}

/** Winters grouped by how deep they froze, deepest first. */
export function brackets(st: SoilFrostStation): Bracket[] {
  const by = new Map<string, Bracket>();
  for (const w of st.winters) {
    const words = bracketWords(w);
    const b = by.get(words) ?? { words, frozen_to_in: w.frozen_to_in, not_to_in: w.not_to_in, winters: [] };
    b.winters.push(w.winter);
    by.set(words, b);
  }
  return [...by.values()].sort((a, b) => (b.frozen_to_in ?? -1) - (a.frozen_to_in ?? -1));
} // prettier-ignore

/** The bracket most winters fall in (the deeper one on a tie), and the deepest. */
export function summary(st: SoilFrostStation): { usual: Bracket; deepest: Bracket; n: number; first: number; last: number } {
  const bs = brackets(st);
  const usual = bs.reduce((a, b) => (b.winters.length > a.winters.length ? b : a));
  const years = st.winters.map((w) => w.winter);
  return { usual, deepest: bs[0], n: years.length, first: Math.min(...years), last: Math.max(...years) };
} // prettier-ignore
