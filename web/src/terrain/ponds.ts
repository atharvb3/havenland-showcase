import { fillDepressions, flowAccumulation } from "./flow";

/**
 * Pond sites from the land's own shape: where water would gather, and where a short dam across a
 * drainage would hold the most water for the earth it takes to build it.
 *
 * - Natural basins: hollows the elevation fills in when water is routed off the land (the depth
 *   between the ground and its filled surface), with the water they'd hold to their spill
 *   point, their area, and the land draining into them.
 * - Dam sites: along drainage lines whose catchment is between a hectare and two square
 *   kilometres (small farm ponds), a dam of the chosen height is tried across the flow: it has
 *   to tie into ground at least as high as its crest within MAX_HALF_LENGTH_M on each side, and
 *   the water it backs up must stay on the land shown and in the dam's own drainage: the pool is
 *   only land that drains through the dam, and ground below the crest that drains elsewhere is
 *   a saddle the water would spill over, so that site doesn't hold. Its fill is the dam's cross-sections (a
 *   12 ft top, 3:1 slopes both sides, NRCS's usual small-pond embankment) along its length; the
 *   site's efficiency is storage over fill.
 *
 * The catchment is the land that drains through the spot; whether it fills the pond in a given
 * year depends on rainfall and soils (NRCS Agriculture Handbook 590), which aren't modelled here.
 * Whether the pond floor holds water is the soil's (NRCS "Pond Reservoir Area" rating, shown
 * beside each site where the survey has it); a pond needs a permit in many states.
 */

export const MIN_CATCHMENT_M2 = 10_000;
export const MAX_CATCHMENT_M2 = 2_000_000;
export const MAX_HALF_LENGTH_M = 60;
export const TOP_WIDTH_M = 12 * 0.3048;
export const SIDE_SLOPE = 3;
const MAX_REACH_M = 200;
/** A small-pond search: dam tries spread along the drainages, and a pool bigger than this many
 * cells is a reservoir, not a farm pond (and too slow to trace). */
const MAX_TRIES = 220;
const MAX_POOL_CELLS = 12_000;

export interface PondSite {
  kind: "basin" | "dam";
  /** The pond's middle (land frame, m), for a label and the soil there. */
  x: number;
  z: number;
  storageM3: number;
  /** Water surface at full pool, m². */
  areaM2: number;
  maxDepthM: number;
  catchmentM2: number;
  /** Dam sites: its ends, crest height over the stream, length and fill. */
  dam?: {
    a: [number, number];
    b: [number, number];
    heightM: number;
    lengthM: number;
    fillM3: number;
  };
  /** Storage over fill (dam sites). */
  efficiency?: number;
  /** The cells of the full pool (grid indices), for the map. */
  cells: number[];
}

export interface PondInput {
  heights: Float32Array;
  n: number;
  r: number;
  /** Only ponds whose middle is in the parcel; null: anywhere on the land shown. */
  inside: ((x: number, z: number) => boolean) | null;
  damHeightM?: number;
  /** How many of each kind to return. */
  limit?: number;
}

export function pondSites(input: PondInput): { basins: PondSite[]; dams: PondSite[] } {
  const { heights, n, r } = input;
  const cell = (2 * r) / (n - 1);
  const cellA = cell * cell;
  const H = input.damHeightM ?? 3;
  const limit = input.limit ?? 5;
  const flow = flowAccumulation(heights, n, cell);
  const filled = fillDepressions(heights, n);
  const xOf = (i: number) => -r + (i % n) * cell;
  const zOf = (i: number) => -r + Math.floor(i / n) * cell;
  const ok = (x: number, z: number) => !input.inside || input.inside(x, z);

  // Who flows into whom, backwards (built once, when a basin needs it).
  let into: { start: Int32Array; from: Int32Array } | null = null;
  const reverse = () => {
    if (into) return into;
    const start = new Int32Array(n * n + 1);
    for (let i = 0; i < n * n; i++) if (flow.to[i] >= 0) start[flow.to[i] + 1]++;
    for (let i = 0; i < n * n; i++) start[i + 1] += start[i];
    const from = new Int32Array(start[n * n]);
    const fill = start.slice(0, n * n);
    for (let i = 0; i < n * n; i++) if (flow.to[i] >= 0) from[fill[flow.to[i]]++] = i;
    return (into = { start, from });
  };
  const upTag = new Int32Array(n * n);
  let upRun = 0;
  const upstreamArea = (cells: number[], tag: number): number => {
    const { start, from } = reverse();
    const stack: number[] = [];
    for (const c of cells) if (upTag[c] !== tag) [upTag[c], stack[stack.length]] = [tag, c];
    let count = 0;
    while (stack.length) {
      const i = stack.pop()!;
      count++;
      for (let k = start[i]; k < start[i + 1]; k++) {
        const j = from[k];
        if (upTag[j] !== tag) {
          upTag[j] = tag;
          stack.push(j);
        }
      }
    }
    return count * cellA;
  };

  // --- Natural basins: connected cells the filling raises by 15 cm or more. ---
  const seen = new Uint8Array(n * n);
  const basins: PondSite[] = [];
  for (let s = 0; s < n * n; s++) {
    if (seen[s] || filled[s] - heights[s] < 0.15) continue;
    const members: number[] = [];
    const stack = [s];
    seen[s] = 1;
    while (stack.length) {
      const i = stack.pop()!;
      members.push(i);
      const row = Math.floor(i / n);
      const col = i % n;
      for (const j of [col > 0 ? i - 1 : -1, col < n - 1 ? i + 1 : -1, row > 0 ? i - n : -1, row < n - 1 ? i + n : -1]) {
        if (j >= 0 && !seen[j] && filled[j] - heights[j] > 0.01) {
          seen[j] = 1;
          stack.push(j);
        }
      }
    }
    let vol = 0;
    let deep = 0;
    let at = members[0];
    for (const i of members) {
      const d = filled[i] - heights[i];
      vol += d * cellA;
      if (d > deep) [deep, at] = [d, i];
    }
    if (vol < 100 || !ok(xOf(at), zOf(at))) continue;
    // The catchment: every cell whose flow reaches the hollow, the hollow included (its flow
    // lines on the filled surface can leave by more than one cell, so no one cell's count is it).
    const catch_ = upstreamArea(members, ++upRun);
    basins.push({ kind: "basin", x: xOf(at), z: zOf(at), storageM3: vol, areaM2: members.length * cellA, maxDepthM: deep, catchmentM2: catch_, cells: members });
  }
  basins.sort((a, b) => b.storageM3 - a.storageM3);

  // --- Dam sites along the drainage lines. ---
  const h = (row: number, col: number) => heights[row * n + col];
  const hAt = (x: number, z: number): number | null => {
    const gx = (x + r) / cell;
    const gz = (z + r) / cell;
    if (gx < 0 || gz < 0 || gx > n - 1 || gz > n - 1) return null;
    const c0 = Math.min(Math.floor(gx), n - 2);
    const r0 = Math.min(Math.floor(gz), n - 2);
    const tx = gx - c0;
    const tz = gz - r0;
    return (h(r0, c0) * (1 - tx) + h(r0, c0 + 1) * tx) * (1 - tz) + (h(r0 + 1, c0) * (1 - tx) + h(r0 + 1, c0 + 1) * tx) * tz;
  };
  const candidates: number[] = [];
  for (let i = 0; i < n * n; i++) {
    const a = flow.area[i];
    if (a >= MIN_CATCHMENT_M2 && a <= MAX_CATCHMENT_M2 && flow.to[i] >= 0 && ok(xOf(i), zOf(i))) candidates.push(i);
  }
  // Spread the tries along the channels (every few metres), most-fed first.
  candidates.sort((a, b) => flow.area[b] - flow.area[a]);
  const step = Math.max(1, Math.floor(candidates.length / MAX_TRIES));
  const dams: PondSite[] = [];
  const mark = new Int32Array(n * n).fill(-1);
  // Per try: 1 drains through the dam's cell, 2 doesn't (memoised along each flow path).
  const drains = new Int32Array(n * n);
  const drainsTo = (j: number, c: number, tag: number): boolean => {
    const path: number[] = [];
    let i = j;
    let yes = false;
    for (;;) {
      if (i === c) {
        yes = true;
        break;
      }
      if (i < 0) break;
      const known = drains[i];
      if (known === tag * 2 + 1 || known === tag * 2 + 2) {
        yes = known === tag * 2 + 1;
        break;
      }
      path.push(i);
      i = flow.to[i];
    }
    for (const p of path) drains[p] = tag * 2 + (yes ? 1 : 2);
    return yes;
  };
  for (let k = 0; k < candidates.length; k += step) {
    const c = candidates[k];
    const cx = xOf(c);
    const cz = zOf(c);
    const t = flow.to[c];
    let fx = xOf(t) - cx;
    let fz = zOf(t) - cz;
    const fl = Math.hypot(fx, fz) || 1;
    [fx, fz] = [fx / fl, fz / fl];
    const ax = -fz;
    const az = fx;
    const crest = heights[c] + H;
    // Tie in each side: walk out along the axis until the ground reaches the crest.
    const ends: [number, number][] = [];
    const sections: number[] = [];
    let closed = true;
    for (const sgn of [-1, 1]) {
      let end: [number, number] | null = null;
      for (let d = cell / 2; d <= MAX_HALF_LENGTH_M; d += cell / 2) {
        const g = hAt(cx + sgn * ax * d, cz + sgn * az * d);
        if (g == null) break;
        if (g >= crest) {
          end = [cx + sgn * ax * d, cz + sgn * az * d];
          break;
        }
        sections.push(crest - g);
      }
      if (!end) {
        closed = false;
        break;
      }
      ends.push(end);
    }
    if (!closed) continue;
    const lengthM = Math.hypot(ends[1][0] - ends[0][0], ends[1][1] - ends[0][1]);
    // Fill: each half-cell slice of the dam, a trapezoid of the top width and 3:1 slopes.
    const fill = (sections.length ? sections : [H]).reduce((s, hh) => s + (TOP_WIDTH_M + SIDE_SLOPE * hh) * hh * (cell / 2), 0);
    // The pool: upstream of the dam (behind its line), below the crest, within reach.
    const pool: number[] = [];
    const stack = [c];
    const tag = k + 1;
    mark[c] = tag;
    let leaks = false;
    let vol = 0;
    let deep = 0;
    while (stack.length) {
      if (pool.length > MAX_POOL_CELLS) {
        leaks = true; // a reservoir, not a small pond
        break;
      }
      const i = stack.pop()!;
      pool.push(i);
      const d = crest - heights[i];
      vol += d * cellA;
      deep = Math.max(deep, d);
      const row = Math.floor(i / n);
      const col = i % n;
      if (row === 0 || col === 0 || row === n - 1 || col === n - 1) leaks = true;
      for (const j of [col > 0 ? i - 1 : -1, col < n - 1 ? i + 1 : -1, row > 0 ? i - n : -1, row < n - 1 ? i + n : -1]) {
        if (j < 0 || mark[j] === tag || heights[j] >= crest) continue;
        const dx = xOf(j) - cx;
        const dz = zOf(j) - cz;
        // Behind the dam: against the flow, and within reach.
        const along = dx * fx + dz * fz;
        if (along > 0 || Math.hypot(dx, dz) > MAX_REACH_M) continue;
        mark[j] = tag;
        if (!drainsTo(j, c, tag)) {
          // Below the crest and draining elsewhere: the pool spills over this saddle (on the
          // dam's own line it's the dam's footing, not a spill).
          if (along < -cell / 2) leaks = true;
          continue;
        }
        stack.push(j);
      }
    }
    if (leaks || vol < 300) continue;
    const mx = pool.reduce((s, i) => s + xOf(i), 0) / pool.length;
    const mz = pool.reduce((s, i) => s + zOf(i), 0) / pool.length;
    dams.push({
      kind: "dam", x: mx, z: mz, storageM3: vol, areaM2: pool.length * cellA, maxDepthM: deep,
      catchmentM2: flow.area[c],
      dam: { a: ends[0], b: ends[1], heightM: H, lengthM, fillM3: fill },
      efficiency: vol / fill, cells: pool,
    }); // prettier-ignore
  }
  dams.sort((a, b) => b.efficiency! - a.efficiency!);
  // Keep sites apart (a site 30 m down the same draw is the same pond).
  const apart = (list: PondSite[]) => {
    const out: PondSite[] = [];
    for (const p of list) {
      if (out.length >= limit) break;
      if (out.every((q) => Math.hypot(q.x - p.x, q.z - p.z) > 60)) out.push(p);
    }
    return out;
  };
  return { basins: apart(basins), dams: apart(dams) };
} // prettier-ignore
