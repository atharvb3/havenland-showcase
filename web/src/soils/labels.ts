/** Placing map-unit labels on a drawn soil map (the land report's figure). */

export type Pt = [number, number];

/** Even-odd point in rings (outer and holes). */
function inRings(rings: Pt[][], x: number, z: number): boolean {
  let inside = false;
  for (const ring of rings) {
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [xi, zi] = ring[i];
      const [xj, zj] = ring[j];
      if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
    }
  }
  return inside;
}

/**
 * Where to label each map unit: sample the view on a grid, keep the samples that fall in the
 * unit (inside the parcel when there is one and the unit reaches it), and take the sample
 * nearest their middle, so the label always sits on the unit itself.
 */
export function labelSpots(
  shapes: { mukey: string; rings: Pt[][] }[],
  view: number[],
  parcel: Pt[] | null,
  steps = 32,
): Map<string, Pt> {
  const hits = new Map<string, { pts: Pt[]; inParcel: Pt[] }>();
  for (let i = 0; i < steps; i++) {
    for (let j = 0; j < steps; j++) {
      const x = view[0] + ((i + 0.5) / steps) * (view[2] - view[0]);
      const z = view[1] + ((j + 0.5) / steps) * (view[3] - view[1]);
      const shape = shapes.find((s) => inRings(s.rings, x, z));
      if (!shape) continue;
      const h = hits.get(shape.mukey) ?? { pts: [], inParcel: [] };
      h.pts.push([x, z]);
      if (parcel && inRings([parcel], x, z)) h.inParcel.push([x, z]);
      hits.set(shape.mukey, h);
    }
  }
  const spots = new Map<string, Pt>();
  for (const [mukey, h] of hits) {
    const pts = h.inParcel.length ? h.inParcel : h.pts;
    const mx = pts.reduce((a, p) => a + p[0], 0) / pts.length;
    const mz = pts.reduce((a, p) => a + p[1], 0) / pts.length;
    spots.set(
      mukey,
      pts.reduce((a, p) =>
        Math.hypot(p[0] - mx, p[1] - mz) < Math.hypot(a[0] - mx, a[1] - mz) ? p : a,
      ),
    );
  }
  return spots;
}
