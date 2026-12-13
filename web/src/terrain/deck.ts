import type { DeckEdit, HeightAt } from "./edits";

/**
 * A deck: a level platform at `y` on posts, over the ground as it is.
 *
 * - Height above grade, from the ground under it (lowest and highest).
 * - Stairs down to the ground at its lowest edge: risers of at most 7¾″ (IRC R311.7.5.1), treads
 *   of 10″ (R311.7.5.2).
 * - A guard along every edge more than 30″ above the ground below it (IRC R312.1.1).
 * - Framing, at typical spacings (IRC R507's span tables say what sizes they need): joists 16″
 *   apart across the short way, two beams the long way with posts and footings every 8 ft,
 *   and 5½″ deck boards with ⅛″ gaps.
 */

export const DECK = {
  maxRiser: 0.1969,
  tread: 0.254,
  guardOver: 0.762,
  joistOc: 0.406,
  postOc: 2.438,
  board: 0.14,
  gap: 0.003,
} as const;

export interface DeckReport {
  areaM2: number;
  /** The surface over the ground: lowest and highest, m. */
  minHeightM: number;
  maxHeightM: number;
  /** Stairs at the lowest edge (0 when it's within a riser of the ground). */
  risers: number;
  stairRunM: number;
  /** Edge length needing a guard, m. */
  guardM: number;
  joists: number;
  joistLengthM: number;
  beams: number;
  posts: number;
  boardM: number;
}

function cornersOf(e: DeckEdit): [number, number][] {
  const { x, z, w, d, rot } = e.shape;
  const c = Math.cos(rot);
  const s = Math.sin(rot);
  return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([u, v]) => {
    const lu = (u * w) / 2;
    const lv = (v * d) / 2;
    return [x + lu * c + lv * s, z - lu * s + lv * c] as [number, number];
  });
} // prettier-ignore

export function deckReport(e: DeckEdit, ground: HeightAt): DeckReport | null {
  const { w, d } = e.shape;
  const ring = cornersOf(e);
  let lo = Infinity;
  let hi = -Infinity;
  let guard = 0;
  let lowestEdge = Infinity;
  for (let i = 0; i < 4; i++) {
    const [ax, az] = ring[i];
    const [bx, bz] = ring[(i + 1) % 4];
    const len = Math.hypot(bx - ax, bz - az);
    const n = Math.max(2, Math.ceil(len / 0.5));
    let edgeMin = Infinity;
    for (let k = 0; k < n; k++) {
      const t = (k + 0.5) / n;
      const g = ground(ax + (bx - ax) * t, az + (bz - az) * t);
      if (g == null) return null;
      const h = e.y - g;
      lo = Math.min(lo, h);
      hi = Math.max(hi, h);
      edgeMin = Math.min(edgeMin, h);
      if (h > DECK.guardOver) guard += len / n;
    }
    lowestEdge = Math.min(lowestEdge, edgeMin);
  }
  const rise = Math.max(0, lowestEdge);
  const risers = rise > DECK.maxRiser ? Math.ceil(rise / DECK.maxRiser) : 0;
  const short = Math.min(w, d);
  const long = Math.max(w, d);
  const perBeam = Math.ceil(long / DECK.postOc) + 1;
  return {
    areaM2: w * d,
    minHeightM: lo,
    maxHeightM: hi,
    risers,
    stairRunM: risers > 1 ? (risers - 1) * DECK.tread : 0,
    guardM: guard,
    joists: Math.ceil(long / DECK.joistOc) + 1,
    joistLengthM: short,
    beams: 2,
    posts: 2 * perBeam,
    boardM: (w * d) / (DECK.board + DECK.gap),
  };
}
