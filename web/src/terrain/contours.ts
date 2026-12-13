/**
 * Contour lines from the land's elevation grid (marching squares): n x n heights over a square
 * of half-width r metres, row 0 north. Segments come back in the land frame: x east, z south,
 * y the contour's height. Every fifth line is an index contour (drawn heavier).
 */

export interface Contours {
  interval: number;
  /** Flat [x0, y0, z0, x1, y1, z1, ...] for ordinary and index lines. */
  minor: Float32Array;
  index: Float32Array;
}

/** A readable interval for the relief: about 20-60 lines across the square. */
export function contourInterval(min: number, max: number): number {
  const relief = Math.max(0.1, max - min);
  for (const step of [0.5, 1, 2, 5, 10, 20, 50]) if (relief / step <= 60) return step;
  return 100;
}

export function contourLines(
  heights: Float32Array,
  n: number,
  r: number,
  interval?: number,
): Contours {
  let min = Infinity;
  let max = -Infinity;
  for (const h of heights) {
    if (h < min) min = h;
    if (h > max) max = h;
  }
  const step = interval ?? contourInterval(min, max);
  const cell = (2 * r) / (n - 1);
  const minor: number[] = [];
  const index: number[] = [];
  // Cell by cell, only the levels that cell spans (most cells span none or one).
  for (let row = 0; row < n - 1; row++) {
    const z0 = -r + row * cell;
    for (let col = 0; col < n - 1; col++) {
      // Corners: a top-left, b top-right, c bottom-right, d bottom-left (row grows south).
      const a = heights[row * n + col];
      const b = heights[row * n + col + 1];
      const c = heights[(row + 1) * n + col + 1];
      const d = heights[(row + 1) * n + col];
      const lo = Math.min(a, b, c, d);
      const hi = Math.max(a, b, c, d);
      const x0 = -r + col * cell;
      for (let k = Math.ceil(lo / step); k * step <= hi; k++) {
        const level = k * step;
        const code =
          (a >= level ? 8 : 0) | (b >= level ? 4 : 0) | (c >= level ? 2 : 0) | (d >= level ? 1 : 0);
        if (code === 0 || code === 15) continue;
        const out = k % 5 === 0 ? index : minor;
        // Edge crossings: top (a-b), right (b-c), bottom (d-c), left (a-d), as [x, z].
        const tx = x0 + ((level - a) / (b - a)) * cell;
        const rz = z0 + ((level - b) / (c - b)) * cell;
        const bx = x0 + ((level - d) / (c - d)) * cell;
        const lz = z0 + ((level - a) / (d - a)) * cell;
        const x1 = x0 + cell;
        const z1 = z0 + cell;
        const seg = (px: number, pz: number, qx: number, qz: number) =>
          out.push(px, level, pz, qx, level, qz);
        switch (code) {
          case 1:
          case 14:
            seg(x0, lz, bx, z1);
            break;
          case 2:
          case 13:
            seg(bx, z1, x1, rz);
            break;
          case 3:
          case 12:
            seg(x0, lz, x1, rz);
            break;
          case 4:
          case 11:
            seg(tx, z0, x1, rz);
            break;
          case 6:
          case 9:
            seg(tx, z0, bx, z1);
            break;
          case 7:
          case 8:
            seg(x0, lz, tx, z0);
            break;
          // Saddles: the centre decides which corners connect.
          case 5:
            if ((a + b + c + d) / 4 >= level) {
              seg(x0, lz, tx, z0);
              seg(bx, z1, x1, rz);
            } else {
              seg(x0, lz, bx, z1);
              seg(tx, z0, x1, rz);
            }
            break;
          case 10:
            if ((a + b + c + d) / 4 >= level) {
              seg(tx, z0, x1, rz);
              seg(x0, lz, bx, z1);
            } else {
              seg(x0, lz, tx, z0);
              seg(bx, z1, x1, rz);
            }
            break;
        }
      }
    }
  }
  return { interval: step, minor: new Float32Array(minor), index: new Float32Array(index) };
}
