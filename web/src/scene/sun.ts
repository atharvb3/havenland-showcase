import * as THREE from "three";

const RAD = Math.PI / 180;

/**
 * Sun direction for a place and time (NOAA's simplified solar position; good to ~0.1°).
 * Returns a unit vector in the local frame used everywhere in the 3D view:
 * x = east, y = up, z = south (three.js's -z is north).
 */
export function sunDirection(lat: number, lon: number, date: Date): THREE.Vector3 {
  const jd = date.getTime() / 86_400_000 + 2_440_587.5;
  const n = jd - 2_451_545.0;
  const meanLon = (280.46 + 0.9856474 * n) % 360;
  const meanAnom = ((357.528 + 0.9856003 * n) % 360) * RAD;
  const eclLon = (meanLon + 1.915 * Math.sin(meanAnom) + 0.02 * Math.sin(2 * meanAnom)) * RAD;
  const obliq = (23.439 - 0.0000004 * n) * RAD;
  const decl = Math.asin(Math.sin(obliq) * Math.sin(eclLon));
  const ra = Math.atan2(Math.cos(obliq) * Math.sin(eclLon), Math.cos(eclLon));

  const gmst = (18.697374558 + 24.06570982441908 * n) % 24;
  const lst = (gmst * 15 + lon) * RAD;
  const hourAngle = lst - ra;
  const phi = lat * RAD;

  const elevation = Math.asin(
    Math.sin(phi) * Math.sin(decl) + Math.cos(phi) * Math.cos(decl) * Math.cos(hourAngle),
  );
  // Azimuth measured from north, clockwise (east = 90°).
  const azimuth = Math.atan2(
    -Math.sin(hourAngle),
    Math.tan(decl) * Math.cos(phi) - Math.sin(phi) * Math.cos(hourAngle),
  );
  return new THREE.Vector3(
    Math.cos(elevation) * Math.sin(azimuth),
    Math.sin(elevation),
    -Math.cos(elevation) * Math.cos(azimuth),
  ).normalize();
}

/** A Date at the given local solar hour (0-24) on the given day, for a longitude. */
export function atSolarHour(day: Date, lon: number, hour: number): Date {
  const utcHour = hour - lon / 15;
  const d = new Date(Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), day.getUTCDate()));
  return new Date(d.getTime() + utcHour * 3_600_000);
}

/** Elevation above the horizon and compass bearing (from north, clockwise), in degrees. */
export function sunAngles(dir: THREE.Vector3): { elevation: number; azimuth: number } {
  const elevation = Math.asin(THREE.MathUtils.clamp(dir.y, -1, 1)) / RAD;
  const azimuth = (Math.atan2(dir.x, -dir.z) / RAD + 360) % 360;
  return { elevation, azimuth };
}

/** "SE" for 135°: the nearest of the 16 compass points. */
export function compassPoint(azimuth: number): string {
  const points = "N NNE NE ENE E ESE SE SSE S SSW SW WSW W WNW NW NNW".split(" ");
  return points[Math.round((((azimuth % 360) + 360) % 360) / 22.5) % 16];
}

// The sun's upper edge at the horizon, with standard refraction (as NOAA defines sunrise).
const HORIZON_DEG = -0.833;

/**
 * Sunrise and sunset as local solar hours on a day, found by bisecting the sun's elevation.
 * Null for a day with no sunrise (polar night) or no sunset (midnight sun).
 */
export function daylightHours(
  lat: number,
  lon: number,
  day: Date,
): { sunrise: number; sunset: number } | null {
  const up = (h: number) =>
    Math.asin(sunDirection(lat, lon, atSolarHour(day, lon, h)).y) / RAD - HORIZON_DEG;
  if (up(12) <= 0 || up(0) > 0) return null;
  const cross = (lo: number, hi: number) => {
    // up(lo) and up(hi) have opposite signs; 30 halvings is far below a second.
    const rising = up(lo) < 0;
    for (let i = 0; i < 30; i++) {
      const mid = (lo + hi) / 2;
      if (up(mid) < 0 === rising) lo = mid;
      else hi = mid;
    }
    return (lo + hi) / 2;
  };
  return { sunrise: cross(0, 12), sunset: cross(12, 24) };
}

export interface StudyDay {
  id: string;
  label: string;
  day: Date;
}

/** Days for a sun study: today, then the solstices and equinox of this year (2020s dates). */
export function studyDays(now = new Date()): StudyDay[] {
  const year = now.getUTCFullYear();
  return [
    { id: "today", label: "Today", day: now },
    { id: "jun", label: "Jun 21 · longest day", day: new Date(Date.UTC(year, 5, 21)) },
    { id: "mar", label: "Mar 20 · equinox", day: new Date(Date.UTC(year, 2, 20)) },
    { id: "dec", label: "Dec 21 · shortest day", day: new Date(Date.UTC(year, 11, 21)) },
  ];
}

/** Sun-study slider range for a day: a quarter hour either side of sunrise and sunset. */
export function hourRange(lat: number, lon: number, day: Date): [number, number] {
  const d = daylightHours(lat, lon, day);
  if (!d) return [5, 19.5];
  return [Math.floor((d.sunrise - 0.25) * 4) / 4, Math.ceil((d.sunset + 0.25) * 4) / 4];
}

/** 10.5 -> "10:30". */
export function clock(hour: number): string {
  const minutes = Math.round(hour * 60);
  return `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, "0")}`;
}
