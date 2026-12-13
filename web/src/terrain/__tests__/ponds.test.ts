import { describe, expect, it } from "vitest";
import { pondSites, SIDE_SLOPE, TOP_WIDTH_M } from "../ponds";

const n = 101;
const r = 150; // 3 m cells

/** A V-shaped valley running north to south (z), its floor falling 2% southward, side slopes 20%,
 * on a 300 m square tilted so all water leaves to the south. */
function valley(): Float32Array {
  const h = new Float32Array(n * n);
  for (let row = 0; row < n; row++)
    for (let col = 0; col < n; col++) {
      const x = col * 3 - r;
      const z = row * 3 - r;
      h[row * n + col] = 100 - 0.02 * z + 0.2 * Math.abs(x);
    }
  return h;
}

describe("pond sites", () => {
  it("finds dam sites across a valley, with storage, a dam that ties in and its fill", () => {
    const { dams, basins } = pondSites({ heights: valley(), n, r, inside: null, damHeightM: 3 });
    expect(basins).toHaveLength(0); // a clean valley has no hollows
    expect(dams.length).toBeGreaterThan(0);
    const d = dams[0];
    // A 3 m dam across 20% side slopes ties in 15 m each side: about 30 m long.
    expect(d.dam!.lengthM).toBeGreaterThan(25);
    expect(d.dam!.lengthM).toBeLessThan(36);
    // Its pool backs up the 2% floor: 3 m / 2% = 150 m long at most; a cone-ish volume.
    expect(d.storageM3).toBeGreaterThan(2000);
    expect(d.maxDepthM).toBeCloseTo(3, 0);
    // The fill is the trapezoids: at most the full-height section times the length.
    expect(d.dam!.fillM3).toBeLessThan((TOP_WIDTH_M + SIDE_SLOPE * 3) * 3 * 36);
    expect(d.efficiency).toBeCloseTo(d.storageM3 / d.dam!.fillM3, 6);
    expect(d.catchmentM2).toBeGreaterThanOrEqual(10_000);
    expect(d.z).toBeLessThan(0 + 150); // the pool lies upstream (north) of the dam's line
  });

  it("finds a natural hollow as a basin, with its volume to the spill point", () => {
    const h = valley();
    // A 6 m deep, 15 m round hollow on the west slope (steeper than the 20% slope it's cut into,
    // so it holds water).
    for (let row = 0; row < n; row++)
      for (let col = 0; col < n; col++) {
        const d = Math.hypot(col * 3 - r - -60, row * 3 - r - 0);
        if (d < 15) h[row * n + col] -= 6 * (1 - d / 15);
      }
    const { basins } = pondSites({ heights: h, n, r, inside: null });
    expect(basins.length).toBeGreaterThan(0);
    const b = basins[0];
    expect(b.x).toBeCloseTo(-60, -1);
    expect(b.storageM3).toBeGreaterThan(100);
    expect(b.maxDepthM).toBeLessThanOrEqual(6.01);
  });

  it("keeps to the parcel, and a dam that can't tie in isn't a site", () => {
    const west = pondSites({ heights: valley(), n, r, inside: (x) => x < -40 });
    expect(west.dams).toHaveLength(0); // the valley floor is at x = 0
    const flat = new Float32Array(n * n).map((_, i) => 100 - 0.02 * (Math.floor(i / n) * 3 - r));
    expect(pondSites({ heights: flat, n, r, inside: null }).dams).toHaveLength(0);
  });
});

describe("a pond holds only its own drainage", () => {
  it("never has more water than land draining to it, and a saddle into the next draw spills", () => {
    // The valley, and east of it a second draw that runs north: high beside the dam sites,
    // low upstream, where only a low ridge parts it from the valley.
    const h = valley();
    for (let row = 0; row < n; row++)
      for (let col = 0; col < n; col++) {
        const x = col * 3 - r;
        const z = row * 3 - r;
        const floor = z < -30 ? 95 + 0.01 * (z + 30) : 95 + 0.5 * (z + 30);
        const draw = floor + 0.5 * Math.abs(x - 40);
        h[row * n + col] = Math.min(h[row * n + col], draw);
      }
    const { dams } = pondSites({ heights: h, n, r, inside: null, damHeightM: 8, limit: 20 });
    expect(dams.length).toBeGreaterThan(0);
    for (const d of dams) {
      expect(d.areaM2).toBeLessThanOrEqual(d.catchmentM2);
      expect(d.maxDepthM).toBeLessThanOrEqual(8.5);
    }
  });
});

describe("a natural hollow's catchment", () => {
  it("is never smaller than the hollow itself, on rough ground", () => {
    // Rough ground: the valley with seeded random bumps and pits (a fixed LCG, so it repeats).
    let seed = 7;
    const rand = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
    const h = valley();
    for (let k = 0; k < 120; k++) {
      const [cx, cz, rad, depth] = [
        rand() * 280 - 140,
        rand() * 280 - 140,
        6 + rand() * 16,
        rand() * 5 - 1.5,
      ];
      for (let row = 0; row < n; row++)
        for (let col = 0; col < n; col++) {
          const d = Math.hypot(col * 3 - r - cx, row * 3 - r - cz);
          if (d < rad) h[row * n + col] -= depth * (1 - d / rad);
        }
    }
    const { basins } = pondSites({ heights: h, n, r, inside: null, limit: 50 });
    expect(basins.length).toBeGreaterThan(0);
    for (const b of basins) expect(b.catchmentM2).toBeGreaterThanOrEqual(b.areaM2);
  });
});
