import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { DECK } from "../terrain/deck";
import type { DeckEdit } from "../terrain/edits";

/**
 * Decks drawn on the land: the platform (decking and joists, 20 cm), posts down to the ground
 * every 8 ft under two beams, and a guard rail along the edges that stand more than 30″ up.
 */

const EARTH_RADIUS = 6_371_000;
const drop = (x: number, z: number) => (x * x + z * z) / (2 * EARTH_RADIUS);

export interface DeckLayer {
  group: THREE.Group;
  dispose(): void;
}

export function buildDecks(decks: DeckEdit[], heightAt: (x: number, z: number) => number | null): DeckLayer {
  const wood: THREE.BufferGeometry[] = [];
  for (const e of decks) {
    const { x, z, w, d, rot } = e.shape;
    const c = Math.cos(rot);
    const s = Math.sin(rot);
    const toLand = (u: number, v: number): [number, number] => [x + u * c + v * s, z - u * s + v * c];
    const y = e.y - drop(x, z);
    const deck = new THREE.BoxGeometry(w, 0.2, d);
    deck.rotateY(rot);
    deck.translate(x, y - 0.1, z);
    wood.push(deck);
    // Posts under two beams, a little in from the long edges.
    const along = w >= d;
    const long = along ? w : d;
    const short = along ? d : w;
    const n = Math.ceil(long / DECK.postOc) + 1;
    for (const side of [-1, 1])
      for (let i = 0; i < n; i++) {
        const t = -long / 2 + (i * long) / (n - 1);
        const off = side * (short / 2 - 0.3);
        const [px, pz] = along ? toLand(t, off) : toLand(off, t);
        const g = heightAt(px, pz);
        if (g == null) continue;
        const h = e.y - 0.2 - g;
        if (h <= 0.02) continue;
        const post = new THREE.BoxGeometry(0.14, h, 0.14);
        post.translate(px, g + h / 2 - drop(px, pz), pz);
        wood.push(post);
      }
    // A guard along each edge, a metre at a time where that part stands over 30″.
    const edges: [number, number, number, number][] = [[-w / 2, -d / 2, w / 2, -d / 2], [w / 2, -d / 2, w / 2, d / 2], [w / 2, d / 2, -w / 2, d / 2], [-w / 2, d / 2, -w / 2, -d / 2]];
    for (const [u0, v0, u1, v1] of edges) {
      const len = Math.hypot(u1 - u0, v1 - v0);
      const m = Math.max(1, Math.ceil(len));
      for (let k = 0; k < m; k++) {
        const t = (k + 0.5) / m;
        const [gx, gz] = toLand(u0 + (u1 - u0) * t, v0 + (v1 - v0) * t);
        const g = heightAt(gx, gz);
        if (g == null || e.y - g <= DECK.guardOver) continue;
        const rail = new THREE.BoxGeometry(len / m + 0.01, 0.06, 0.06);
        rail.rotateY(rot + Math.atan2(-(v1 - v0), u1 - u0));
        rail.translate(gx, y + 0.95, gz);
        const post = new THREE.BoxGeometry(0.06, 0.95, 0.06);
        post.translate(gx, y + 0.475, gz);
        wood.push(rail, post);
      }
    }
  }
  const group = new THREE.Group();
  group.name = "decks";
  const geo = wood.length ? mergeGeometries(wood) : null;
  wood.forEach((g) => g.dispose());
  const mat = new THREE.MeshStandardMaterial({ color: "#8f6a46", roughness: 0.85 });
  if (geo) {
    const mesh = new THREE.Mesh(geo, mat);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
  }
  return { group, dispose: () => { geo?.dispose(); mat.dispose(); } };
} // prettier-ignore
