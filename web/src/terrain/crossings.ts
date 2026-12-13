import { flowAccumulation, type Flow } from "./flow";
import { pathLand, type DriveEdit, type HeightAt } from "./edits";

/**
 * Where water crosses a driveway: the natural drainage (the ground before any edits, run
 * through the flow model) sampled along the drive's line. Where a channel draining at least
 * `minArea` crosses, the drive needs a culvert or a dip to let it through; sizing one takes
 * the local design rainfall, so only the draining area is given. The flow grid covers the
 * parcel square: water from further upslope isn't counted, so areas near its edge are low.
 */

export interface Crossing {
  x: number;
  z: number;
  /** The flow grid cell the channel crosses at. */
  cell: number;
  /** Metres along the drive from its start. */
  along: number;
  /** Area draining through the crossing, m². */
  areaM2: number;
  /** How far along the drive the channel stays under it, m (long: it runs along a channel). */
  runM: number;
}

/** Half an acre: below this, water spreads in a sheet rather than a channel. A design choice. */
export const CULVERT_AREA_M2 = 2000;

export interface NaturalFlow extends Flow {
  n: number;
  radius: number;
  /** The longest flow path into each cell, m, and the height where it starts. */
  longest: Float32Array;
  top: Float32Array;
}

/** The length of one step between neighbouring cells: a diagonal step is √2 cells. */
const stepM = (a: number, b: number, n: number, cell: number) =>
  (a % n !== b % n && Math.floor(a / n) !== Math.floor(b / n) ? Math.SQRT2 : 1) * cell;

/** For each cell, the longest path water takes to reach it, and that path's starting height. */
function longestPaths(flow: Flow, n: number, cell: number) {
  const longest = new Float32Array(n * n);
  const top = Float32Array.from(flow.filled);
  for (const i of flow.order) {
    const j = flow.to[i];
    if (j < 0) continue;
    const step = stepM(i, j, n, cell);
    if (longest[i] + step > longest[j]) {
      longest[j] = longest[i] + step;
      top[j] = top[i];
    }
  }
  return { longest, top };
}

/** The channel's slope just above and below a cell: the fall over a few cells of its path, m/m. */
export function channelSlope(flow: NaturalFlow, cell: number, reach = 4): number {
  const { n, radius: r, to, filled } = flow;
  const size = (2 * r) / (n - 1);
  // Down the path a few cells; up it, by the neighbour that drains the most into each cell.
  let down = cell;
  let dDown = 0;
  for (let k = 0; k < reach && to[down] >= 0; k++) {
    const j = to[down];
    dDown += stepM(down, j, n, size);
    down = j;
  }
  let up = cell;
  let dUp = 0;
  for (let k = 0; k < reach; k++) {
    const row = Math.floor(up / n);
    const col = up % n;
    let best = -1;
    for (let dr = -1; dr <= 1; dr++)
      for (let dc = -1; dc <= 1; dc++) {
        const rr = row + dr;
        const cc = col + dc;
        if ((dr || dc) && rr >= 0 && cc >= 0 && rr < n && cc < n) {
          const i = rr * n + cc;
          if (to[i] === up && (best < 0 || flow.area[i] > flow.area[best])) best = i;
        }
      }
    if (best < 0) break;
    dUp += stepM(best, up, n, size);
    up = best;
  }
  const run = dUp + dDown;
  return run > 0 ? Math.max(0, (filled[up] - filled[down]) / run) : 0;
}

let cached: { key: string; flow: NaturalFlow } | null = null;

/** The drainage of the unedited ground over the land grid (computed once per land). */
export function naturalFlow(base: HeightAt, n: number, radius: number): NaturalFlow | null {
  const key = `${n}|${radius}|${base(0, 0)}|${base(radius / 2, -radius / 3)}|${base(-radius / 4, radius / 5)}`;
  if (cached?.key === key) return cached.flow;
  const cell = (2 * radius) / (n - 1);
  const heights = new Float32Array(n * n);
  for (let row = 0; row < n; row++) {
    for (let col = 0; col < n; col++) {
      const h = base(col * cell - radius, row * cell - radius);
      if (h == null) return null;
      heights[row * n + col] = h;
    }
  }
  const acc = flowAccumulation(heights, n, cell);
  const flow = { ...acc, ...longestPaths(acc, n, cell), n, radius };
  cached = { key, flow };
  return flow;
}

export function driveCrossings(e: DriveEdit, flow: NaturalFlow, minArea = CULVERT_AREA_M2): Crossing[] {
  const { n, radius: r, area } = flow;
  const cell = (2 * r) / (n - 1);
  const land = pathLand(e.shape);
  const out: Crossing[] = [];
  let run = 0;
  let current: Crossing | null = null;
  let first = 0;
  let last = -Infinity;
  // Within half the drive's width plus a cell of the line: a channel the drive sits across.
  const reachCells = Math.max(1, Math.ceil((e.shape.w / 2) / cell));
  for (let i = 0; i + 1 < land.length; i++) {
    const [ax, az] = land[i];
    const [bx, bz] = land[i + 1];
    const len = Math.hypot(bx - ax, bz - az);
    const steps = Math.max(1, Math.ceil(len / (cell / 2)));
    for (let k = 0; k < steps; k++) {
      const t = k / steps;
      const x = ax + (bx - ax) * t;
      const z = az + (bz - az) * t;
      const col = Math.round((x + r) / cell);
      const row = Math.round((z + r) / cell);
      let best = 0;
      let at = -1;
      for (let dr = -reachCells; dr <= reachCells; dr++)
        for (let dc = -reachCells; dc <= reachCells; dc++) {
          const rr = row + dr;
          const cc = col + dc;
          if (rr >= 0 && cc >= 0 && rr < n && cc < n && area[rr * n + cc] > best) {
            best = area[rr * n + cc];
            at = rr * n + cc;
          }
        }
      const along = run + len * t;
      if (best >= minArea) {
        if (current && along - last < 3 * cell) {
          current.runM = along - first;
          if (best > current.areaM2) Object.assign(current, { x, z, along, areaM2: best, cell: at });
        } else {
          current = { x, z, cell: at, along, areaM2: best, runM: 0 };
          first = along;
          out.push(current);
        }
        last = along;
      }
    }
    run += len;
  }
  return out;
} // prettier-ignore
