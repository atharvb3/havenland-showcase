/**
 * What can be seen from a point over the land grid: rays fan out from the observer across the
 * grid, and along each one a cell is visible when it rises above every elevation angle seen so
 * far (a radial line-of-sight sweep). The blocking surface can include tree crowns, so a cell
 * under a forest shows as visible only where its crowns themselves are in view.
 */

export interface ViewshedInput {
  /** Surface heights (terrain, plus crowns if counted), n x n over ±r, row 0 north. */
  surface: Float32Array;
  n: number;
  r: number;
  /** Observer position (land frame) and eye height (absolute, same datum as the surface). */
  ox: number;
  oz: number;
  eye: number;
  rays?: number;
}

export interface Viewshed {
  /** 1 visible, 0 hidden, per grid point. */
  visible: Uint8Array;
  /** Share of the grid's points in view. */
  share: number;
}

export function viewshed({ surface, n, r, ox, oz, eye, rays = 2880 }: ViewshedInput): Viewshed {
  const cell = (2 * r) / (n - 1);
  const visible = new Uint8Array(n * n);
  const reach = Math.hypot(r + Math.abs(ox), r + Math.abs(oz));
  const step = cell * 0.5;
  for (let k = 0; k < rays; k++) {
    const a = (k / rays) * Math.PI * 2;
    const dx = Math.cos(a);
    const dz = Math.sin(a);
    let maxSlope = -Infinity;
    for (let d = step; d < reach; d += step) {
      const x = ox + dx * d;
      const z = oz + dz * d;
      const col = Math.round((x + r) / cell);
      const row = Math.round((z + r) / cell);
      if (col < 0 || row < 0 || col >= n || row >= n) break;
      const i = row * n + col;
      // Height of the earth's curve drop over d is ~d²/12.7 km: a few cm here, left out.
      const slope = (surface[i] - eye) / d;
      if (slope >= maxSlope) {
        visible[i] = 1;
        maxSlope = slope;
      }
    }
  }
  // The observer's own cell.
  const oc = Math.round((ox + r) / cell);
  const or = Math.round((oz + r) / cell);
  if (oc >= 0 && or >= 0 && oc < n && or < n) visible[or * n + oc] = 1;
  let seen = 0;
  for (const v of visible) seen += v;
  return { visible, share: seen / (n * n) };
}

/** Raise the terrain by each tree's height inside its crown, for a blocking surface. */
export function withCrowns(
  heights: Float32Array,
  n: number,
  r: number,
  trees: [number, number, number, number][],
): Float32Array {
  const out = Float32Array.from(heights);
  const cell = (2 * r) / (n - 1);
  for (const [x, z, h, w] of trees) {
    const c0 = Math.max(0, Math.floor((x - w + r) / cell));
    const c1 = Math.min(n - 1, Math.ceil((x + w + r) / cell));
    const r0 = Math.max(0, Math.floor((z - w + r) / cell));
    const r1 = Math.min(n - 1, Math.ceil((z + w + r) / cell));
    const ground = heights[Math.round((z + r) / cell) * n + Math.round((x + r) / cell)] ?? 0;
    for (let row = r0; row <= r1; row++) {
      for (let col = c0; col <= c1; col++) {
        if (Math.hypot(-r + col * cell - x, -r + row * cell - z) > w) continue;
        const i = row * n + col;
        out[i] = Math.max(out[i], ground + h);
      }
    }
  }
  return out;
}

/** Visible land warm and clear, hidden land dimmed (row 0 north). */
export function viewImage(visible: Uint8Array, n: number): ImageData {
  const img = new ImageData(n, n);
  for (let i = 0; i < n * n; i++) {
    img.data.set(visible[i] ? [255, 214, 120, 70] : [24, 33, 52, 150], i * 4);
  }
  return img;
}
