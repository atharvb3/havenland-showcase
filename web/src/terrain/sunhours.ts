/**
 * Hours of direct sun on the ground through a day: for each point of the land grid near a
 * focus, and for each moment the sun is up, a ray toward the sun is tested against the terrain
 * (out to the edge of the detailed square), the mapped tree crowns and the placed buildings.
 *
 * The far horizon (hills beyond the detailed square) isn't tested, so mornings and evenings
 * in deep valleys can read sunnier than they are; the key says so.
 */

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

/** A building as a box: centre, half-sizes, turn (radians about y), base and top heights. */
export interface Box {
  x: number;
  z: number;
  halfW: number;
  halfD: number;
  rotY: number;
  y0: number;
  y1: number;
}

/** A tree crown as an upright ellipsoid. */
export interface Crown {
  x: number;
  z: number;
  cy: number;
  rx: number;
  ry: number;
}

export interface SunHoursInput {
  heights: Float32Array;
  n: number;
  r: number;
  /** Grid points within `radius` metres of (fx, fz) are computed. */
  fx: number;
  fz: number;
  radius: number;
  /** Sun directions (unit, x east, y up, z south) and the hours each one stands for. */
  suns: { dir: Vec3; hours: number }[];
  crowns: Crown[];
  boxes: Box[];
}

export interface SunHours {
  /** Hours per grid point (NaN outside the computed area). */
  hours: Float32Array;
  maxHours: number;
}

const BUCKET = 20; // metres, for finding crowns near a ray (wider than the widest crown)

export function sunHours(input: SunHoursInput): SunHours {
  const { heights, n, r, fx, fz, radius } = input;
  const cell = (2 * r) / (n - 1);
  const hoursAt = sunTester(input);
  const hours = new Float32Array(n * n).fill(NaN);
  let maxHours = 0;
  for (let row = 0; row < n; row++) {
    const z = -r + row * cell;
    if (Math.abs(z - fz) > radius) continue;
    for (let col = 0; col < n; col++) {
      const x = -r + col * cell;
      if (Math.hypot(x - fx, z - fz) > radius) continue;
      const sum = hoursAt(x, z, heights[row * n + col]);
      hours[row * n + col] = sum;
      maxHours = Math.max(maxHours, sum);
    }
  }
  return { hours, maxHours };
}

/** What the sun-hours map tests against: the land, its trees and buildings, and the suns. */
export type SunScene = Omit<SunHoursInput, "fx" | "fz" | "radius">;

/**
 * Hours of direct sun at one point (x, z) on the ground at height `y` (the grid's own
 * heights; 15 cm above it is tested), set up once for a scene so it can be asked many times.
 */
export function sunTester(input: SunScene): (x: number, z: number, y: number) => number {
  const { heights, n, r, suns, crowns, boxes } = input;
  const cell = (2 * r) / (n - 1);
  const hAt = (x: number, z: number): number | null => {
    const gx = (x + r) / cell;
    const gz = (z + r) / cell;
    if (gx < 0 || gz < 0 || gx > n - 1 || gz > n - 1) return null;
    const c0 = Math.min(Math.floor(gx), n - 2);
    const r0 = Math.min(Math.floor(gz), n - 2);
    const tx = gx - c0;
    const tz = gz - r0;
    const h = (row: number, col: number) => heights[row * n + col];
    return (
      (h(r0, c0) * (1 - tx) + h(r0, c0 + 1) * tx) * (1 - tz) +
      (h(r0 + 1, c0) * (1 - tx) + h(r0 + 1, c0 + 1) * tx) * tz
    );
  };
  let maxH = -Infinity;
  for (const h of heights) if (h > maxH) maxH = h;

  // Crowns bucketed on a coarse grid.
  const buckets = new Map<number, Crown[]>();
  const key = (bx: number, bz: number) => bx * 100_003 + bz;
  let tallest = -Infinity;
  for (const c of crowns) {
    tallest = Math.max(tallest, c.cy + c.ry);
    const k = key(Math.floor(c.x / BUCKET), Math.floor(c.z / BUCKET));
    if (!buckets.has(k)) buckets.set(k, []);
    buckets.get(k)!.push(c);
  }
  // (Absolute heights: the highest crown top; buildings are tested exactly, separately.)
  const visited = new Map<number, number>();
  let stamp = 0;

  /** Does the ray from o toward d pass through the crown (or start inside it)? */
  const hitsCrown = (o: Vec3, d: Vec3, c: Crown) => {
    // Into the crown's unit-sphere space, then a ray-sphere test.
    const ox = (o.x - c.x) / c.rx;
    const oy = (o.y - c.cy) / c.ry;
    const oz = (o.z - c.z) / c.rx;
    const dx = d.x / c.rx;
    const dy = d.y / c.ry;
    const dz = d.z / c.rx;
    const a = dx * dx + dy * dy + dz * dz;
    const b = 2 * (ox * dx + oy * dy + oz * dz);
    const cc = ox * ox + oy * oy + oz * oz - 1;
    const disc = b * b - 4 * a * cc;
    return disc >= 0 && (-b + Math.sqrt(disc)) / (2 * a) > 0;
  };

  const hitsBox = (o: Vec3, d: Vec3, b: Box) => {
    // Slab test in the box's own axes.
    const c = Math.cos(b.rotY);
    const s = Math.sin(b.rotY);
    const px = o.x - b.x;
    const pz = o.z - b.z;
    const lo = [px * c - pz * s, o.y, px * s + pz * c];
    const ld = [d.x * c - d.z * s, d.y, d.x * s + d.z * c];
    const min = [-b.halfW, b.y0, -b.halfD];
    const max = [b.halfW, b.y1, b.halfD];
    let t0 = 0;
    let t1 = Infinity;
    for (let i = 0; i < 3; i++) {
      if (Math.abs(ld[i]) < 1e-12) {
        if (lo[i] < min[i] || lo[i] > max[i]) return false;
        continue;
      }
      let ta = (min[i] - lo[i]) / ld[i];
      let tb = (max[i] - lo[i]) / ld[i];
      if (ta > tb) [ta, tb] = [tb, ta];
      t0 = Math.max(t0, ta);
      t1 = Math.min(t1, tb);
      if (t0 > t1) return false;
    }
    return t1 > 1e-6;
  };

  return (x, z, y) => {
    const o = { x, y: y + 0.15, z };
    let sum = 0;
    for (const { dir: d, hours: w } of suns) {
      if (d.y <= 0) continue;
      if (!lit(o, d)) continue;
      sum += w;
    }
    return sum;
  };

  function lit(o: Vec3, d: Vec3): boolean {
    // Buildings (few): exact boxes. A point inside a footprint is under its roof: dark.
    for (const b of boxes) if (hitsBox(o, d, b)) return false;
    // Trees and terrain: march toward the sun with a growing step.
    const horiz = Math.hypot(d.x, d.z) || 1e-9;
    const rise = d.y / horiz; // metres up per metre across
    const top = Math.max(maxH, tallest);
    stamp++;
    let step = 1;
    for (let dist = step; ; dist += step, step = Math.min(6, step * 1.15)) {
      const x = o.x + (d.x / horiz) * dist;
      const z = o.z + (d.z / horiz) * dist;
      const y = o.y + rise * dist;
      if (y > top) return true; // above every hill and tree from here on
      const h = hAt(x, z);
      if (h == null) return true; // left the detailed land
      if (y < h) return false; // the ground is in the way
      if (y > tallest) continue;
      const bx = Math.floor(x / BUCKET);
      const bz = Math.floor(z / BUCKET);
      for (let i = -1; i <= 1; i++) {
        for (let j = -1; j <= 1; j++) {
          const k = key(bx + i, bz + j);
          if (visited.get(k) === stamp) continue;
          visited.set(k, stamp);
          for (const c of buckets.get(k) ?? []) if (hitsCrown(o, d, c)) return false;
        }
      }
    }
  }
}

/** sunHours in a Web Worker (falls back to the main thread where workers aren't available). */
export function sunHoursAsync(input: SunHoursInput): {
  promise: Promise<SunHours>;
  cancel(): void;
} {
  if (typeof Worker === "undefined") {
    return { promise: Promise.resolve(sunHours(input)), cancel: () => {} };
  }
  const worker = new Worker(new URL("./sunhours.worker.ts", import.meta.url), { type: "module" });
  const promise = new Promise<SunHours>((resolve, reject) => {
    worker.onmessage = (e: MessageEvent<SunHours>) => {
      resolve(e.data);
      worker.terminate();
    };
    worker.onerror = (e) => {
      reject(new Error(e.message));
      worker.terminate();
    };
  });
  // The heights are copied, not transferred: the land keeps using its own.
  worker.postMessage(input);
  return { promise, cancel: () => worker.terminate() };
}
