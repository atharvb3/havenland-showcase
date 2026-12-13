/**
 * Where water runs over the land: depressions filled (priority-flood), then each cell drains
 * to its steepest downhill neighbour (D8) and flow accumulates downhill. The result is the
 * area, in m², draining through each cell; high values trace gullies and streams.
 *
 * The grid only covers the parcel square, so water arriving from upslope outside it isn't
 * counted: channels near the square's uphill edges carry more than shown.
 */

const D8 = [
  [-1, -1],
  [-1, 0],
  [-1, 1],
  [0, -1],
  [0, 1],
  [1, -1],
  [1, 0],
  [1, 1],
] as const;

/** A binary min-heap of cell indices keyed by elevation. */
class Heap {
  private idx: number[] = [];
  private key: number[] = [];
  get size() {
    return this.idx.length;
  }
  push(i: number, k: number) {
    this.idx.push(i);
    this.key.push(k);
    let c = this.idx.length - 1;
    while (c > 0) {
      const p = (c - 1) >> 1;
      if (this.key[p] <= this.key[c]) break;
      this.swap(p, c);
      c = p;
    }
  }
  pop(): number {
    const top = this.idx[0];
    const lastI = this.idx.pop()!;
    const lastK = this.key.pop()!;
    if (this.idx.length) {
      this.idx[0] = lastI;
      this.key[0] = lastK;
      let p = 0;
      for (;;) {
        const l = 2 * p + 1;
        const r = l + 1;
        let m = p;
        if (l < this.idx.length && this.key[l] < this.key[m]) m = l;
        if (r < this.idx.length && this.key[r] < this.key[m]) m = r;
        if (m === p) break;
        this.swap(p, m);
        p = m;
      }
    }
    return top;
  }
  private swap(a: number, b: number) {
    [this.idx[a], this.idx[b]] = [this.idx[b], this.idx[a]];
    [this.key[a], this.key[b]] = [this.key[b], this.key[a]];
  }
}

/**
 * Fill depressions so every cell can drain to the edge (Barnes et al. 2014, priority-flood,
 * with a tiny epsilon so flats still slope toward their outlet).
 */
export function fillDepressions(heights: Float32Array, n: number, eps = 1e-4): Float32Array {
  const z = Float64Array.from(heights);
  const done = new Uint8Array(n * n);
  const heap = new Heap();
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      if (r === 0 || c === 0 || r === n - 1 || c === n - 1) {
        heap.push(r * n + c, z[r * n + c]);
        done[r * n + c] = 1;
      }
    }
  }
  while (heap.size) {
    const i = heap.pop();
    const r = Math.floor(i / n);
    const c = i % n;
    for (const [dr, dc] of D8) {
      const rr = r + dr;
      const cc = c + dc;
      if (rr < 0 || cc < 0 || rr >= n || cc >= n) continue;
      const j = rr * n + cc;
      if (done[j]) continue;
      done[j] = 1;
      if (z[j] <= z[i]) z[j] = z[i] + eps;
      heap.push(j, z[j]);
    }
  }
  return Float32Array.from(z);
}

export interface Flow {
  /** Downhill neighbour of each cell (-1 where water leaves the square). */
  to: Int32Array;
  /** Area draining through each cell, m² (its own cell included). */
  area: Float32Array;
  /** The heights with depressions filled, that the water follows. */
  filled: Float32Array;
  /** Cells from highest to lowest (each cell's upslope cells come before it). */
  order: Uint32Array;
}

export function flowAccumulation(heights: Float32Array, n: number, cellM: number): Flow {
  const z = fillDepressions(heights, n);
  const to = new Int32Array(n * n).fill(-1);
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      const i = r * n + c;
      let best = 0;
      for (const [dr, dc] of D8) {
        const rr = r + dr;
        const cc = c + dc;
        if (rr < 0 || cc < 0 || rr >= n || cc >= n) continue;
        const drop = (z[i] - z[rr * n + cc]) / (dr && dc ? Math.SQRT2 : 1);
        if (drop > best) {
          best = drop;
          to[i] = rr * n + cc;
        }
      }
    }
  }
  // Highest first, so every cell has received its upslope water before passing it on.
  const order = new Uint32Array(n * n).map((_, i) => i).sort((a, b) => z[b] - z[a]);
  const area = new Float32Array(n * n).fill(cellM * cellM);
  for (const i of order) if (to[i] >= 0) area[to[i]] += area[i];
  return { to, area, filled: z, order };
}

/**
 * Channel segments where at least `minArea` m² drains through, as flat [x0, z0, x1, z1, ...]
 * in the land frame with each segment's draining area (for width and colour).
 */
export function channels(
  flow: Flow,
  n: number,
  r: number,
  minArea: number,
): { segs: Float32Array; areas: Float32Array } {
  const cell = (2 * r) / (n - 1);
  const segs: number[] = [];
  const areas: number[] = [];
  for (let i = 0; i < n * n; i++) {
    const j = flow.to[i];
    if (j < 0 || flow.area[i] < minArea) continue;
    segs.push(-r + (i % n) * cell, -r + Math.floor(i / n) * cell);
    segs.push(-r + (j % n) * cell, -r + Math.floor(j / n) * cell);
    areas.push(flow.area[i]);
  }
  return { segs: new Float32Array(segs), areas: new Float32Array(areas) };
}
