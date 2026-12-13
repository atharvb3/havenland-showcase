import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { LevelEdit } from "../terrain/edits";
import { paint } from "../building/materials";

/**
 * Retaining walls on a pad's walled sides: a 20 cm concrete wall along the edge, a metre at a
 * time, from the lower of the pad and the ground beside it to the higher (and a little above,
 * as a cap). The land under it is already shaped (the walled side drops at 4:1).
 */

const EARTH_RADIUS = 6_371_000;
const drop = (x: number, z: number) => (x * x + z * z) / (2 * EARTH_RADIUS);
const THICK = 0.2;

export interface PadWallLayer {
  group: THREE.Group;
  dispose(): void;
}

export function buildPadWalls(
  pads: LevelEdit[],
  heightAt: (x: number, z: number) => number | null,
): PadWallLayer {
  const parts: THREE.BufferGeometry[] = [];
  for (const e of pads) {
    if (e.shape.kind !== "rect" || !e.walls?.length) continue;
    const { x, z, w, d, rot } = e.shape;
    const c = Math.cos(rot);
    const s = Math.sin(rot);
    const toLand = (u: number, v: number): [number, number] => [x + u * c + v * s, z - u * s + v * c];
    for (const side of e.walls) {
      const along = side === "n" || side === "s";
      const len = along ? w : d;
      const n = Math.max(1, Math.ceil(len));
      for (let i = 0; i < n; i++) {
        const t = -len / 2 + ((i + 0.5) * len) / n;
        const edge = (off: number): [number, number] =>
          side === "n" ? toLand(t, -d / 2 - off) : side === "s" ? toLand(t, d / 2 + off) : side === "e" ? toLand(w / 2 + off, t) : toLand(-w / 2 - off, t);
        const [mx, mz] = edge(THICK / 2);
        const [ox, oz] = edge(0.6);
        const g = heightAt(ox, oz);
        if (g == null) continue;
        const lo = Math.min(g, e.y);
        const hi = Math.max(g, e.y) + 0.15;
        if (hi - lo < 0.2) continue;
        const box = new THREE.BoxGeometry(len / n + 0.01, hi - lo, THICK);
        // Along the wall: the shape's u axis for north and south sides, its v axis for the others.
        const [dx, dz] = along ? [c, -s] : [s, c];
        box.rotateY(-Math.atan2(dz, dx));
        box.translate(mx, (lo + hi) / 2 - drop(mx, mz), mz);
        parts.push(box);
      }
    }
  }
  const group = new THREE.Group();
  group.name = "pad-walls";
  const geo = parts.length ? mergeGeometries(parts) : null;
  parts.forEach((p) => p.dispose());
  if (geo) {
    const mesh = new THREE.Mesh(geo, paint("#b9b4aa", 0.85));
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
  }
  return {
    group,
    dispose: () => geo?.dispose(),
  };
} // prettier-ignore
