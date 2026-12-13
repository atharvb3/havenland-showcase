import * as THREE from "three";
import type { Wind } from "../api/types";

/**
 * The wind rose laid on the land around a point: one petal per compass octant, pointing the
 * way the wind comes from, its length the share of hours from there (NOAA hourly normals).
 * Petals follow the ground, sampled every few metres.
 */

export const OCTANTS = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];
const HALF_DEG = 20;

/** A point at a compass bearing (degrees clockwise from north) and distance, in the land frame. */
export function bearingPoint(
  cx: number,
  cz: number,
  bearingDeg: number,
  d: number,
): [number, number] {
  const a = (bearingDeg * Math.PI) / 180;
  return [cx + Math.sin(a) * d, cz - Math.cos(a) * d];
}

export function buildWindRose(
  wind: Wind,
  cx: number,
  cz: number,
  heightAt: (x: number, z: number) => number | null,
  radius = 40,
): { object: THREE.Object3D; dispose(): void } {
  const group = new THREE.Group();
  group.name = "wind-rose";
  const max = Math.max(10, ...OCTANTS.map((o) => wind.rose[o] ?? 0));
  const material = new THREE.MeshBasicMaterial({
    color: "#3987e5",
    transparent: true,
    opacity: 0.55,
    depthWrite: false,
    side: THREE.DoubleSide,
    toneMapped: false,
  });
  const geos: THREE.BufferGeometry[] = [];
  const y = (x: number, z: number) => (heightAt(x, z) ?? 0) + 0.35;
  OCTANTS.forEach((o, i) => {
    const pct = wind.rose[o] ?? 0;
    if (pct <= 0) return;
    const len = (pct / max) * radius;
    const rings = Math.max(2, Math.ceil(len / 3));
    const arcs = 8;
    const pos: number[] = [];
    // Rows of points from the centre out, each row across the wedge.
    const at = (ri: number, ai: number) => {
      const d = (ri / rings) * len;
      const b = i * 45 - HALF_DEG + (ai / arcs) * 2 * HALF_DEG;
      const [x, z] = bearingPoint(cx, cz, b, d);
      return [x, y(x, z), z];
    };
    for (let ri = 0; ri < rings; ri++) {
      for (let ai = 0; ai < arcs; ai++) {
        const a = at(ri, ai);
        const b = at(ri, ai + 1);
        const c = at(ri + 1, ai);
        const d = at(ri + 1, ai + 1);
        pos.push(...a, ...c, ...d, ...a, ...d, ...b);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    const mesh = new THREE.Mesh(geo, material);
    mesh.renderOrder = 3;
    group.add(mesh);
    geos.push(geo);
  });
  return {
    object: group,
    dispose() {
      geos.forEach((g) => g.dispose());
      material.dispose();
    },
  };
}
