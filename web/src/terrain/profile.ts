import type { LonLat } from "../parcel/geometry";

/**
 * Elevation profiles from the open Terrain Tiles on AWS (Mapzen/Tilezen "terrarium" PNGs,
 * the same tiles as the map's 3D terrain): height = R × 256 + G + B / 256 − 32768 metres.
 * In the US they're built from USGS 3DEP (about 3-10 m); elsewhere from SRTM and others.
 */

export const TILE_URL = "https://s3.amazonaws.com/elevation-tiles-prod/terrarium";
export const TILE_ZOOM = 14; // ~7-10 m per pixel in the lower 48
const SIZE = 256;
const R_EARTH_M = 6_371_008.8;
const RAD = Math.PI / 180;

export function decodeTerrarium(r: number, g: number, b: number): number {
  return r * 256 + g + b / 256 - 32768;
}

/** Fractional tile coordinates (x, y) of a point at a zoom (web mercator). */
export function tileXY(lon: number, lat: number, z: number): [number, number] {
  const n = 2 ** z;
  const x = ((lon + 180) / 360) * n;
  const y = ((1 - Math.asinh(Math.tan(lat * RAD)) / Math.PI) / 2) * n;
  return [x, y];
}

export function haversineM(a: LonLat, b: LonLat): number {
  const h =
    Math.sin(((b[1] - a[1]) * RAD) / 2) ** 2 +
    Math.cos(a[1] * RAD) * Math.cos(b[1] * RAD) * Math.sin(((b[0] - a[0]) * RAD) / 2) ** 2;
  return 2 * R_EARTH_M * Math.asin(Math.sqrt(h));
}

/** Points along the path, evenly spaced by distance, with their distance from the start. */
export function samplePath(
  path: LonLat[],
  maxSamples = 300,
  minStepM = 5,
): { p: LonLat; d: number }[] {
  const legs = path.slice(1).map((b, i) => haversineM(path[i], b));
  const total = legs.reduce((a, b) => a + b, 0);
  if (path.length < 2 || total === 0) return path.slice(0, 1).map((p) => ({ p, d: 0 }));
  const step = Math.max(minStepM, total / (maxSamples - 1));
  const out: { p: LonLat; d: number }[] = [];
  let leg = 0;
  let legStart = 0;
  for (let d = 0; d < total + step / 2; d += step) {
    const at = Math.min(d, total);
    while (leg < legs.length - 1 && at > legStart + legs[leg]) legStart += legs[leg++];
    const t = legs[leg] ? (at - legStart) / legs[leg] : 0;
    const [a, b] = [path[leg], path[leg + 1]];
    out.push({ p: [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], d: at });
    if (at === total) break;
  }
  // The last step can stop short of the end (its remainder under half a step): end exactly there.
  if (out[out.length - 1].d < total) out.push({ p: path[path.length - 1], d: total });
  return out;
}

export interface ProfileStats {
  lengthM: number;
  minM: number;
  maxM: number;
  gainM: number;
  lossM: number;
  /**
   * Steepest grade over any stretch of at least `window` metres, in percent (signed); null when
   * the route is shorter than one window.
   */
  maxGradePct: number | null;
  /** Where along the path that steepest stretch starts, metres (null with no grade). */
  maxGradeAtM: number | null;
  avgGradePct: number;
}

/**
 * Totals for a profile. Grades are measured over stretches of at least `window` metres, so
 * one noisy pixel can't make a 60% "grade" (driveway rules of thumb talk about sustained
 * grades). Gain and loss count every rise and fall between samples.
 */
export function profileStats(pts: { d: number; h: number }[], window = 20): ProfileStats {
  let gain = 0;
  let loss = 0;
  let max: { g: number; at: number } | null = null;
  for (let i = 1; i < pts.length; i++) {
    const dh = pts[i].h - pts[i - 1].h;
    if (dh > 0) gain += dh;
    else loss -= dh;
  }
  for (let i = 0, j = 0; i < pts.length; i++) {
    while (j < pts.length && pts[j].d - pts[i].d < window) j++;
    if (j >= pts.length) break;
    const g = ((pts[j].h - pts[i].h) / (pts[j].d - pts[i].d)) * 100;
    if (!max || Math.abs(g) > Math.abs(max.g)) max = { g, at: pts[i].d };
  }
  const hs = pts.map((p) => p.h);
  const length = pts.length ? pts[pts.length - 1].d : 0;
  return {
    lengthM: length,
    minM: Math.min(...hs),
    maxM: Math.max(...hs),
    gainM: gain,
    lossM: loss,
    maxGradePct: max?.g ?? null,
    maxGradeAtM: max?.at ?? null,
    avgGradePct: length ? ((hs[hs.length - 1] - hs[0]) / length) * 100 : 0,
  };
}

// --- tiles ------------------------------------------------------------------------------

const tiles = new Map<string, Promise<Uint8ClampedArray>>();

async function tile(z: number, x: number, y: number): Promise<Uint8ClampedArray> {
  const key = `${z}/${x}/${y}`;
  let hit = tiles.get(key);
  if (!hit) {
    hit = (async () => {
      const res = await fetch(`${TILE_URL}/${key}.png`);
      if (!res.ok) throw new Error(`Terrain tile ${key} answered HTTP ${res.status}`);
      const bitmap = await createImageBitmap(await res.blob());
      const canvas = new OffscreenCanvas(SIZE, SIZE);
      const ctx = canvas.getContext("2d")!;
      ctx.drawImage(bitmap, 0, 0);
      return ctx.getImageData(0, 0, SIZE, SIZE).data;
    })();
    hit.catch(() => tiles.delete(key)); // try again next time
    tiles.set(key, hit);
  }
  return hit;
}

/** Elevation in metres at a point, bilinear between the tile's pixel centres. */
export async function elevationAt(p: LonLat, z = TILE_ZOOM): Promise<number> {
  const [fx, fy] = tileXY(p[0], p[1], z);
  const px = fx * SIZE - 0.5;
  const py = fy * SIZE - 0.5;
  const x0 = Math.floor(px);
  const y0 = Math.floor(py);
  const at = async (gx: number, gy: number) => {
    const tx = Math.floor(gx / SIZE);
    const ty = Math.floor(gy / SIZE);
    const data = await tile(z, tx, ty);
    const i = ((gy - ty * SIZE) * SIZE + (gx - tx * SIZE)) * 4;
    return decodeTerrarium(data[i], data[i + 1], data[i + 2]);
  };
  const [a, b, c, d] = await Promise.all([
    at(x0, y0),
    at(x0 + 1, y0),
    at(x0, y0 + 1),
    at(x0 + 1, y0 + 1),
  ]);
  const tx = px - x0;
  const ty = py - y0;
  return (a * (1 - tx) + b * tx) * (1 - ty) + (c * (1 - tx) + d * tx) * ty;
}

export async function elevationProfile(path: LonLat[]) {
  const samples = samplePath(path);
  const hs = await Promise.all(samples.map((s) => elevationAt(s.p)));
  const pts = samples.map((s, i) => ({ ...s, h: hs[i] }));
  return { pts, stats: profileStats(pts) };
}
