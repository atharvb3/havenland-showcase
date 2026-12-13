/**
 * WGS 84 latitude and longitude to UTM (Krüger's series, to the sixth order: well under a
 * millimetre inside a zone), with the zone's EPSG code, the grid convergence and the point scale
 * factor. For geo-referencing exports (IFC's map conversion).
 */

const A = 6378137;
const F = 1 / 298.257223563;
const K0 = 0.9996;
const RAD = Math.PI / 180;

const N = F / (2 - F);
const AA = (A / (1 + N)) * (1 + N ** 2 / 4 + N ** 4 / 64 + N ** 6 / 256);
const ALPHA = [
  N / 2 - (2 / 3) * N ** 2 + (5 / 16) * N ** 3 + (41 / 180) * N ** 4 - (127 / 288) * N ** 5 + (7891 / 37800) * N ** 6,
  (13 / 48) * N ** 2 - (3 / 5) * N ** 3 + (557 / 1440) * N ** 4 + (281 / 630) * N ** 5 - (1983433 / 1935360) * N ** 6,
  (61 / 240) * N ** 3 - (103 / 140) * N ** 4 + (15061 / 26880) * N ** 5 + (167603 / 181440) * N ** 6,
  (49561 / 161280) * N ** 4 - (179 / 168) * N ** 5 + (6601661 / 7257600) * N ** 6,
  (34729 / 80640) * N ** 5 - (3418889 / 1995840) * N ** 6,
  (212378941 / 319334400) * N ** 6,
]; // prettier-ignore

export interface Utm {
  zone: number;
  north: boolean;
  epsg: number;
  easting: number;
  northing: number;
  /** Grid convergence, radians: how far grid north lies east of true north. */
  convergence: number;
  /** Point scale factor (grid distance over ground distance on the ellipsoid). */
  scale: number;
}

export function utmZone(lon: number): number {
  return Math.min(60, Math.max(1, Math.floor((lon + 180) / 6) + 1));
}

export function toUtm(lat: number, lon: number, zone = utmZone(lon)): Utm {
  const lon0 = ((zone - 1) * 6 - 180 + 3) * RAD;
  const phi = lat * RAD;
  const lam = lon * RAD - lon0;
  const e = Math.sqrt(F * (2 - F));
  const t = Math.sinh(Math.atanh(Math.sin(phi)) - e * Math.atanh(e * Math.sin(phi)));
  const xiP = Math.atan2(t, Math.cos(lam));
  const etaP = Math.atanh(Math.sin(lam) / Math.sqrt(1 + t * t));
  let xi = xiP;
  let eta = etaP;
  let p = 1;
  let q = 0;
  for (let j = 1; j <= 6; j++) {
    const a = ALPHA[j - 1];
    xi += a * Math.sin(2 * j * xiP) * Math.cosh(2 * j * etaP);
    eta += a * Math.cos(2 * j * xiP) * Math.sinh(2 * j * etaP);
    p += 2 * j * a * Math.cos(2 * j * xiP) * Math.cosh(2 * j * etaP);
    q += 2 * j * a * Math.sin(2 * j * xiP) * Math.sinh(2 * j * etaP);
  }
  const north = lat >= 0;
  const easting = 500_000 + K0 * AA * eta;
  const northing = (north ? 0 : 10_000_000) + K0 * AA * xi;
  // Convergence and scale (Karney 2011, eqs. 13-14).
  const gammaP = Math.atan2(q, p);
  const gammaPP = Math.atan2(t * Math.tan(lam), Math.sqrt(1 + t * t));
  const convergence = gammaP + gammaPP;
  const sinPhi = Math.sin(phi);
  const kP = Math.sqrt(1 - e * e * sinPhi * sinPhi) * Math.sqrt(1 + Math.tan(phi) ** 2) / Math.hypot(t, Math.cos(lam));
  const scale = K0 * (AA / A) * Math.hypot(p, q) * kP;
  return { zone, north, epsg: (north ? 32600 : 32700) + zone, easting, northing, convergence, scale };
} // prettier-ignore
