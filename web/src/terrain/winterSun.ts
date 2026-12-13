import { sunAt } from "../building/daylight";
import { pathLand, type DriveEdit, type HeightAt } from "./edits";

/**
 * Where a drive stays icy: direct sun on it at midwinter (the winter solstice), every 5 m along
 * it and every 15 minutes of solar time, with hills between it and the sun counted (the land
 * grid, out to 800 m). A stretch that gets under an hour is where ice and snow linger; with its
 * grade, the person can judge whether it's a climb they'd want on ice. Trees aren't counted, so
 * under forest it's sunnier here than on the ground.
 */

const DAY = 355;
const STATION_M = 5;
const STEP_H = 0.25;
const RAY_STEP = 10;
const RAY_MAX = 800;
export const SHADY_H = 1;

export interface WinterStretch {
  fromM: number;
  toM: number;
  /** Least sun along it, hours, and its steepest grade (of the ground under the line). */
  hours: number;
  gradePct: number;
}

export interface WinterSun {
  stations: { s: number; hours: number }[];
  shady: WinterStretch[];
}

export function driveWinterSun(e: DriveEdit, heightAt: HeightAt, lat: number): WinterSun | null {
  const pts = pathLand(e.shape);
  if (pts.length < 2) return null;
  const suns: { dx: number; dz: number; tan: number }[] = [];
  for (let t = -12; t < 12; t += STEP_H) {
    const sun = sunAt(lat, DAY, t + STEP_H / 2);
    if (sun.altDeg <= 0) continue;
    const az = (sun.azDeg * Math.PI) / 180;
    // Toward the sun: east is +x, north is -z.
    suns.push({ dx: Math.sin(az), dz: -Math.cos(az), tan: Math.tan((sun.altDeg * Math.PI) / 180) });
  }
  const stations: { s: number; x: number; z: number; y: number; hours: number }[] = [];
  let run = 0;
  for (let i = 0; i + 1 < pts.length; i++) {
    const [ax, az] = pts[i];
    const [bx, bz] = pts[i + 1];
    const len = Math.hypot(bx - ax, bz - az);
    for (let d = i ? STATION_M - (run % STATION_M || STATION_M) : 0; d <= len; d += STATION_M) {
      const x = ax + ((bx - ax) * d) / (len || 1);
      const z = az + ((bz - az) * d) / (len || 1);
      const y = heightAt(x, z);
      if (y == null) continue;
      let hours = 0;
      for (const sun of suns) {
        let lit = true;
        for (let r = RAY_STEP; r <= RAY_MAX && lit; r += RAY_STEP) {
          const g = heightAt(x + sun.dx * r, z + sun.dz * r);
          if (g == null) break;
          if (g - y > r * sun.tan) lit = false;
        }
        if (lit) hours += STEP_H;
      }
      stations.push({ s: run + d, x, z, y, hours });
    }
    run += len;
  }
  const shady: WinterStretch[] = [];
  let cur: WinterStretch | null = null;
  stations.forEach((p, i) => {
    const prev = stations[i - 1];
    const grade = prev ? (Math.abs(p.y - prev.y) / Math.max(p.s - prev.s, 1e-6)) * 100 : 0;
    if (p.hours < SHADY_H) {
      if (!cur) {
        cur = { fromM: p.s, toM: p.s, hours: p.hours, gradePct: 0 };
        shady.push(cur);
      } else cur.gradePct = Math.max(cur.gradePct, grade);
      cur.toM = p.s;
      cur.hours = Math.min(cur.hours, p.hours);
    } else cur = null;
  });
  return { stations: stations.map(({ s, hours }) => ({ s, hours })), shady };
}
