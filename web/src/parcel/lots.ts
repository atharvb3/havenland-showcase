/**
 * Splitting a parcel into lots: lines drawn across it (straight or bent) cut it into pieces,
 * each measured exactly: area, perimeter, frontage on a road, and buildable ground. Land frame
 * (metres east and south of the site point). A line has to cross a piece from edge to edge to
 * cut it; one that stops short cuts nothing. Lot rules (minimum size, frontage) come with the
 * law layer.
 */

export type Pt = [number, number];
export type Ring = Pt[];

export interface Lot {
  ring: Ring;
  areaM2: number;
  perimeterM: number;
  /** Boundary within `ROAD_NEAR` m of a road's centreline. */
  frontageM: number;
  /** Buildable ground inside it, when a buildable map was given. */
  buildableM2: number | null;
}

/** How close a lot edge must run to a road centreline to count as frontage (a road's half
 * width plus a typical right-of-way margin). */
export const ROAD_NEAR = 15;
const EPS = 1e-7;

export function ringArea(r: Ring): number {
  let a = 0;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++)
    a += r[j][0] * r[i][1] - r[i][0] * r[j][1];
  return Math.abs(a) / 2;
}

export function insideRing(r: Ring, x: number, z: number): boolean {
  let inside = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const [xi, zi] = r[i];
    const [xj, zj] = r[j];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

/** Where segments ab and cd cross: t along ab, u along cd, both in (0, 1) bar a hair. */
function cross(a: Pt, b: Pt, c: Pt, d: Pt) {
  const r = [b[0] - a[0], b[1] - a[1]];
  const s = [d[0] - c[0], d[1] - c[1]];
  const den = r[0] * s[1] - r[1] * s[0];
  if (Math.abs(den) < 1e-12) return null; // parallel or collinear: not a crossing
  const t = ((c[0] - a[0]) * s[1] - (c[1] - a[1]) * s[0]) / den;
  const u = ((c[0] - a[0]) * r[1] - (c[1] - a[1]) * r[0]) / den;
  if (t < -EPS || t > 1 + EPS || u < EPS || u > 1 - EPS) return null;
  return { t, u, p: [a[0] + r[0] * t, a[1] + r[1] * t] as Pt };
}

/** A line's ends pushed out a little, so one drawn to an edge reaches across it. */
function extend(line: Pt[], by = 1.5): Pt[] {
  if (line.length < 2) return line;
  const out = line.map((p) => [...p] as Pt);
  const push = (i: number, j: number) => {
    const dx = out[i][0] - out[j][0];
    const dz = out[i][1] - out[j][1];
    const l = Math.hypot(dx, dz) || 1;
    out[i] = [out[i][0] + (dx / l) * by, out[i][1] + (dz / l) * by];
  };
  push(0, 1);
  push(out.length - 1, out.length - 2);
  return out;
}

interface Cut {
  /** Entry and exit: the point, the ring edge it's on (edge e runs ring[e] -> ring[e+1]),
   * and how far along that edge. */
  p: Pt;
  pe: number;
  pu: number;
  q: Pt;
  qe: number;
  qu: number;
  /** The line's own corners between entry and exit. */
  mid: Pt[];
}

/** The first stretch of the line that crosses the ring from edge to edge, inside it. */
function firstCut(ring: Ring, line: Pt[]): Cut | null {
  const hits: { s: number; p: Pt; e: number; u: number }[] = [];
  for (let k = 0; k + 1 < line.length; k++) {
    for (let e = 0; e < ring.length; e++) {
      const h = cross(line[k], line[k + 1], ring[e], ring[(e + 1) % ring.length]);
      if (h) hits.push({ s: k + h.t, p: h.p, e, u: h.u });
    }
  }
  hits.sort((a, b) => a.s - b.s);
  const at = (s: number): Pt => {
    const k = Math.min(line.length - 2, Math.floor(s));
    const t = s - k;
    return [
      line[k][0] + (line[k + 1][0] - line[k][0]) * t,
      line[k][1] + (line[k + 1][1] - line[k][1]) * t,
    ];
  };
  for (let i = 0; i + 1 < hits.length; i++) {
    const [h1, h2] = [hits[i], hits[i + 1]];
    if (h2.s - h1.s < 1e-9) continue;
    const m = at((h1.s + h2.s) / 2);
    if (!insideRing(ring, m[0], m[1])) continue;
    const mid: Pt[] = [];
    for (let k = Math.floor(h1.s) + 1; k <= h2.s; k++) if (k > h1.s && k < h2.s) mid.push(line[k]);
    return { p: h1.p, pe: h1.e, pu: h1.u, q: h2.p, qe: h2.e, qu: h2.u, mid };
  }
  return null;
}

/** The ring's corners walking forward from just after (e, u) to just before (e2, u2). */
function walk(ring: Ring, e: number, u: number, e2: number, u2: number): Pt[] {
  const n = ring.length;
  const out: Pt[] = [];
  if (e === e2 && u2 > u) return out; // the next point is further along the same edge
  let i = (e + 1) % n;
  for (let guard = 0; guard < n; guard++) {
    out.push(ring[i]);
    if (i === e2) break;
    i = (i + 1) % n;
  }
  return out;
}

function split(ring: Ring, c: Cut): [Ring, Ring] {
  const a: Ring = [c.p, ...c.mid, c.q, ...walk(ring, c.qe, c.qu, c.pe, c.pu)];
  const b: Ring = [c.q, ...[...c.mid].reverse(), c.p, ...walk(ring, c.pe, c.pu, c.qe, c.qu)];
  return [a, b];
}

/** The parcel cut by every line, in order. */
export function splitParcel(parcel: Ring, lines: Pt[][]): Ring[] {
  let pieces: Ring[] = [parcel];
  for (const raw of lines) {
    if (raw.length < 2) continue;
    const line = extend(raw);
    for (let guard = 0; guard < 200; guard++) {
      let changed = false;
      const next: Ring[] = [];
      for (const piece of pieces) {
        const c = changed ? null : firstCut(piece, line);
        if (!c) {
          next.push(piece);
          continue;
        }
        const [a, b] = split(piece, c);
        // A sliver from a line grazing a corner isn't a lot.
        if (ringArea(a) < 1 || ringArea(b) < 1) next.push(piece);
        else {
          next.push(a, b);
          changed = true;
        }
      }
      pieces = next;
      if (!changed) break;
    }
  }
  return pieces;
} // prettier-ignore

/** Whether (x, z) on an edge running along (ux, uz) faces a road: within ROAD_NEAR of a road
 * segment running within 30° of the edge's direction (a side edge meeting the road isn't
 * frontage). */
function alongRoad(line: Pt[], x: number, z: number, ux: number, uz: number): boolean {
  for (let i = 0; i + 1 < line.length; i++) {
    const [ax, az] = line[i];
    const [bx, bz] = line[i + 1];
    const dx = bx - ax;
    const dz = bz - az;
    const l2 = dx * dx + dz * dz;
    if (l2 < 1e-9) continue;
    const t = Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / l2));
    if (Math.hypot(x - ax - dx * t, z - az - dz * t) > ROAD_NEAR) continue;
    if (Math.abs((dx * ux + dz * uz) / Math.sqrt(l2)) >= Math.cos(Math.PI / 6)) return true;
  }
  return false;
}

/** Each lot's measures. `buildable` is the buildable grid (0 = buildable), to count per lot. */
export function measureLots(
  pieces: Ring[],
  roads: Pt[][],
  buildable?: { cells: Uint8Array; n: number; cellM: number; radius: number } | null,
): Lot[] {
  return pieces.map((ring) => {
    let perimeter = 0;
    let frontage = 0;
    for (let i = 0; i < ring.length; i++) {
      const [ax, az] = ring[i];
      const [bx, bz] = ring[(i + 1) % ring.length];
      const len = Math.hypot(bx - ax, bz - az);
      perimeter += len;
      // Sample the edge every metre or so.
      const steps = Math.max(1, Math.ceil(len));
      for (let k = 0; k < steps; k++) {
        const t = (k + 0.5) / steps;
        const x = ax + (bx - ax) * t;
        const z = az + (bz - az) * t;
        if (len > 0 && roads.some((r) => alongRoad(r, x, z, (bx - ax) / len, (bz - az) / len)))
          frontage += len / steps;
      }
    }
    let buildableM2: number | null = null;
    if (buildable) {
      const { cells, n, cellM, radius: r } = buildable;
      const xs = ring.map((p) => p[0]);
      const zs = ring.map((p) => p[1]);
      const c0 = Math.max(0, Math.floor((Math.min(...xs) + r) / cellM));
      const c1 = Math.min(n - 1, Math.ceil((Math.max(...xs) + r) / cellM));
      const r0 = Math.max(0, Math.floor((Math.min(...zs) + r) / cellM));
      const r1 = Math.min(n - 1, Math.ceil((Math.max(...zs) + r) / cellM));
      let count = 0;
      for (let row = r0; row <= r1; row++)
        for (let col = c0; col <= c1; col++)
          if (!cells[row * n + col] && insideRing(ring, col * cellM - r, row * cellM - r)) count++;
      buildableM2 = count * cellM * cellM;
    }
    return {
      ring,
      areaM2: ringArea(ring),
      perimeterM: perimeter,
      frontageM: frontage,
      buildableM2,
    };
  });
}

/** Each lot against the person's minimums (null: no check): too small, too little frontage. */
export function lotChecks(
  lots: Lot[],
  min: { minAreaM2: number | null; minFrontageM: number | null },
): { small: boolean; narrow: boolean }[] {
  return lots.map((l) => ({
    small: min.minAreaM2 != null && l.areaM2 < min.minAreaM2,
    narrow: min.minFrontageM != null && l.frontageM < min.minFrontageM,
  }));
}

export interface LotYield {
  /** How many lots of the smallest size the parcel's area holds. */
  byArea: number;
  /** How many the road frontage holds at the least frontage each (null: not set or unknown). */
  byFrontage: number | null;
  /** The most there can be: the smaller of the two. */
  most: number;
}

/**
 * The most lots a parcel can split into, from its area and its frontage along roads: an upper
 * bound, since lines rarely fall so neatly (and a shared road through it adds frontage but
 * takes area). Area is the buildable ground when that's known, else the whole parcel.
 */
export function lotYield(opts: {
  areaM2: number;
  frontageM: number | null;
  minAreaM2: number;
  minFrontageM: number | null;
}): LotYield {
  const byArea = Math.max(0, Math.floor(opts.areaM2 / opts.minAreaM2 + 1e-9));
  const byFrontage =
    opts.minFrontageM != null && opts.frontageM != null
      ? Math.max(0, Math.floor(opts.frontageM / opts.minFrontageM + 1e-9))
      : null;
  return { byArea, byFrontage, most: byFrontage == null ? byArea : Math.min(byArea, byFrontage) };
}
