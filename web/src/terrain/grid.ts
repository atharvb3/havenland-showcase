import { apiUrl } from "../api/client";
import type { Land } from "../api/types";

/**
 * The land's elevation grid: n x n heights (row 0 north, column 0 west) over a square of
 * half-width r, as the API serves it. Shared by the 3D view and the land report.
 */

export async function loadHeights(info: Land): Promise<Float32Array> {
  const res = await fetch(apiUrl(info.dem.url));
  if (!res.ok) throw new Error(`Couldn't load the elevation grid (${res.status})`);
  return new Float32Array(await res.arrayBuffer());
}

/**
 * Height relative to `base` at a point in the land frame (metres east, south of the centre),
 * interpolated between grid points; null off the grid.
 */
export function gridHeightAt(heights: Float32Array, n: number, r: number, base: number) {
  return (x: number, z: number): number | null => {
    const fx = ((x + r) / (2 * r)) * (n - 1);
    const fz = ((z + r) / (2 * r)) * (n - 1);
    if (fx < 0 || fz < 0 || fx > n - 1 || fz > n - 1) return null;
    const c0 = Math.min(Math.floor(fx), n - 2);
    const r0 = Math.min(Math.floor(fz), n - 2);
    const tx = fx - c0;
    const tz = fz - r0;
    const h = (row: number, col: number) => heights[row * n + col];
    const top = h(r0, c0) * (1 - tx) + h(r0, c0 + 1) * tx;
    const bottom = h(r0 + 1, c0) * (1 - tx) + h(r0 + 1, c0 + 1) * tx;
    return top * (1 - tz) + bottom * tz - base;
  };
}
