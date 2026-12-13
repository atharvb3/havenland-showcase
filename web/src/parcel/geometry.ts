/**
 * Parcel boundary geometry, matching the API's app/parcel.py (same sphere, same formulas), so
 * the live figures while drawing equal the saved ones. Points are [lon, lat]; rings close
 * themselves (no repeated first point).
 */

export type LonLat = [number, number];

export const R_EARTH_M = 6_371_008.8;
export const SQM_PER_ACRE = 4046.8564224;
export const FT_PER_M = 1 / 0.3048;
const RAD = Math.PI / 180;

export function areaM2(ring: LonLat[]): number {
  let total = 0;
  for (let i = 0; i < ring.length; i++) {
    const [lon1, lat1] = ring[i];
    const [lon2, lat2] = ring[(i + 1) % ring.length];
    total += (lon2 - lon1) * RAD * (2 + Math.sin(lat1 * RAD) + Math.sin(lat2 * RAD));
  }
  return (Math.abs(total) * R_EARTH_M ** 2) / 2;
}

export function perimeterM(ring: LonLat[], closed = true): number {
  let total = 0;
  const edges = closed ? ring.length : ring.length - 1;
  for (let i = 0; i < edges; i++) {
    const [lon1, lat1] = ring[i];
    const [lon2, lat2] = ring[(i + 1) % ring.length];
    const h =
      Math.sin(((lat2 - lat1) * RAD) / 2) ** 2 +
      Math.cos(lat1 * RAD) * Math.cos(lat2 * RAD) * Math.sin(((lon2 - lon1) * RAD) / 2) ** 2;
    total += 2 * R_EARTH_M * Math.asin(Math.sqrt(h));
  }
  return total;
}

const orient = (a: LonLat, b: LonLat, c: LonLat) =>
  (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);

const onSegment = (a: LonLat, b: LonLat, p: LonLat) =>
  Math.min(a[0], b[0]) <= p[0] &&
  p[0] <= Math.max(a[0], b[0]) &&
  Math.min(a[1], b[1]) <= p[1] &&
  p[1] <= Math.max(a[1], b[1]);

/** Do segments a-b and c-d cross or touch (a shared or collinear point counts)? */
function meet(a: LonLat, b: LonLat, c: LonLat, d: LonLat): boolean {
  const d1 = orient(a, b, c);
  const d2 = orient(a, b, d);
  const d3 = orient(c, d, a);
  const d4 = orient(c, d, b);
  if (d1 !== 0 && d2 !== 0 && d3 !== 0 && d4 !== 0) {
    return d1 > 0 !== d2 > 0 && d3 > 0 !== d4 > 0;
  }
  return (
    (d1 === 0 && onSegment(a, b, c)) ||
    (d2 === 0 && onSegment(a, b, d)) ||
    (d3 === 0 && onSegment(c, d, a)) ||
    (d4 === 0 && onSegment(c, d, b))
  );
}

/** Neighbouring edges a-v and v-b doubling back along each other. */
function foldsBack(a: LonLat, v: LonLat, b: LonLat): boolean {
  if (orient(a, v, b) !== 0) return false;
  return (a[0] - v[0]) * (b[0] - v[0]) + (a[1] - v[1]) * (b[1] - v[1]) > 0;
}

/**
 * Do any edges of the closed ring cross, touch, or run along each other (beyond the corner
 * neighbouring edges share)? Matches the API's parcel.self_intersects.
 */
export function selfIntersects(ring: LonLat[]): boolean {
  const n = ring.length;
  for (let i = 0; i < n; i++) {
    if (foldsBack(ring[i], ring[(i + 1) % n], ring[(i + 2) % n])) return true;
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue; // they share the first point
      if (meet(ring[i], ring[(i + 1) % n], ring[j], ring[(j + 1) % n])) return true;
    }
  }
  return false;
}

/** Under this (m²) a boundary encloses no area worth the name; matches the API. */
export const MIN_AREA_M2 = 1;

/** Even-odd point in polygon, in lon/lat (fine at parcel scale). */
export function contains(ring: LonLat[], lon: number, lat: number): boolean {
  let inside = false;
  for (let i = 0; i < ring.length; i++) {
    const [x1, y1] = ring[i];
    const [x2, y2] = ring[(i + 1) % ring.length];
    if (y1 > lat !== y2 > lat && lon < x1 + ((lat - y1) * (x2 - x1)) / (y2 - y1)) {
      inside = !inside;
    }
  }
  return inside;
}

/** "4.21 acres (1.70 ha)"; small lots in square feet too. */
export function formatArea(m2: number): string {
  const acres = m2 / SQM_PER_ACRE;
  const ha = m2 / 10_000;
  if (acres < 1) {
    const sqft = Math.round(m2 * FT_PER_M ** 2);
    return `${acres.toFixed(2)} acres (${sqft.toLocaleString("en-US")} ft², ${Math.round(m2).toLocaleString("en-US")} m²)`;
  }
  const digits = acres < 100 ? 2 : 1;
  return `${acres.toLocaleString("en-US", { maximumFractionDigits: digits, minimumFractionDigits: digits })} acres (${ha.toFixed(ha < 100 ? 2 : 1)} ha)`;
}

/** "1,750 ft (533 m)". */
export function formatLength(m: number): string {
  return `${Math.round(m * FT_PER_M).toLocaleString("en-US")} ft (${Math.round(m).toLocaleString("en-US")} m)`;
}

// The 3D land view's frame (see api/app/land.py): equirectangular metres about the site.
const LAND_M_PER_DEG = 111_320;

/** [lon, lat] → [east m, south m] from the site point, as the 3D land view places things. */
export function toLandFrame(p: LonLat, siteLat: number, siteLon: number): [number, number] {
  return [
    (p[0] - siteLon) * LAND_M_PER_DEG * Math.cos(siteLat * RAD),
    -(p[1] - siteLat) * LAND_M_PER_DEG,
  ];
}

/** The inverse of toLandFrame: [east m, south m] from the site point → [lon, lat]. */
export function fromLandFrame(x: number, z: number, siteLat: number, siteLon: number): LonLat {
  return [siteLon + x / (LAND_M_PER_DEG * Math.cos(siteLat * RAD)), siteLat - z / LAND_M_PER_DEG];
}

/**
 * A boundary from a GeoJSON or KML file: the outer ring of the largest polygon in it.
 * Throws with a plain reason when there's none.
 */
export function ringFromFile(name: string, text: string): LonLat[] {
  const rings =
    /\.kml$/i.test(name) || text.trimStart().startsWith("<") ? kmlRings(text) : geojsonRings(text);
  if (!rings.length) throw new Error("No polygon found in that file");
  const cleaned = rings
    .map(closeless)
    .filter((r) => r.length >= 3)
    .sort((a, b) => areaM2(b) - areaM2(a));
  if (!cleaned.length) throw new Error("The file's polygon has fewer than 3 points");
  return cleaned[0];
}

function closeless(ring: LonLat[]): LonLat[] {
  const out: LonLat[] = [];
  for (const p of ring) {
    const last = out[out.length - 1];
    if (!last || last[0] !== p[0] || last[1] !== p[1]) out.push([p[0], p[1]]);
  }
  if (
    out.length > 1 &&
    out[0][0] === out[out.length - 1][0] &&
    out[0][1] === out[out.length - 1][1]
  ) {
    out.pop();
  }
  return out;
}

function geojsonRings(text: string): LonLat[][] {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error("That file isn't GeoJSON (or KML)");
  }
  const rings: LonLat[][] = [];
  const visit = (g: unknown): void => {
    if (!g || typeof g !== "object") return;
    const o = g as {
      type?: string;
      coordinates?: unknown;
      geometry?: unknown;
      features?: unknown[];
      geometries?: unknown[];
    };
    if (o.type === "FeatureCollection") o.features?.forEach(visit);
    else if (o.type === "Feature") visit(o.geometry);
    else if (o.type === "GeometryCollection") o.geometries?.forEach(visit);
    else if (o.type === "Polygon") rings.push((o.coordinates as LonLat[][])[0]);
    else if (o.type === "MultiPolygon")
      (o.coordinates as LonLat[][][]).forEach((p) => rings.push(p[0]));
  };
  visit(data);
  return rings
    .filter(Array.isArray)
    .map((r) => r.map((p) => [Number(p[0]), Number(p[1])] as LonLat));
}

function kmlRings(text: string): LonLat[][] {
  // KML's polygon outlines: <outerBoundaryIs><LinearRing><coordinates>lon,lat[,alt] ...
  const rings: LonLat[][] = [];
  const outer =
    /<(?:\w+:)?outerBoundaryIs\b[\s\S]*?<(?:\w+:)?coordinates>([\s\S]*?)<\/(?:\w+:)?coordinates>/g;
  for (const m of text.matchAll(outer)) {
    rings.push(
      m[1]
        .trim()
        .split(/\s+/)
        .map((t) => t.split(",").map(Number))
        .filter((v) => v.length >= 2 && v.every(Number.isFinite))
        .map((v) => [v[0], v[1]] as LonLat),
    );
  }
  return rings;
}
