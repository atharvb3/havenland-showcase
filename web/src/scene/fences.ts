import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { FENCES, fencePosts, type FenceEdit, type HeightAt } from "../terrain/edits";

/**
 * Fences drawn along their lines on the land: posts where fencePosts puts them, and between
 * each pair, the fence's kind (wires, rails, boards, or a deer fence's mesh), following the
 * ground. A design drawn to its stated height and spacing, not a mapped fence.
 */

const EARTH_RADIUS = 6_371_000;
const drop = (x: number, z: number) => (x * x + z * z) / (2 * EARTH_RADIUS);

/** A box `len` long (along +x), lifted `y0..y1`, `t` thick, from (ax, ay, az) towards (bx, by,
 * bz), tilted to follow the ground between them. */
function span(
  a: THREE.Vector3,
  b: THREE.Vector3,
  y0: number,
  y1: number,
  t: number,
): THREE.BufferGeometry {
  const run = Math.hypot(b.x - a.x, b.z - a.z);
  const rise = b.y - a.y;
  const len = Math.hypot(run, rise);
  const geo = new THREE.BoxGeometry(len, y1 - y0, t);
  geo.translate(len / 2, (y0 + y1) / 2, 0);
  geo.rotateZ(Math.atan2(rise, run));
  geo.rotateY(-Math.atan2(b.z - a.z, b.x - a.x));
  geo.translate(a.x, a.y, a.z);
  return geo;
}

export interface FenceLayer {
  group: THREE.Group;
  dispose(): void;
}

export function buildFences(edits: FenceEdit[], heightAt: HeightAt): FenceLayer {
  const group = new THREE.Group();
  group.name = "fences";
  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];
  for (const e of edits) {
    const posts = fencePosts(e).map(([x, z]) => {
      const y = (heightAt(x, z) ?? 0) - drop(x, z);
      return new THREE.Vector3(x, y, z);
    });
    if (posts.length < 2) continue;
    const h = e.height;
    const wood = new THREE.MeshStandardMaterial({ color: FENCES[e.kind].color, roughness: 0.9 });
    materials.push(wood);
    const parts: THREE.BufferGeometry[] = [];
    const postSize = e.kind === "board" || e.kind === "rail" ? 0.12 : 0.09;
    for (const p of posts) {
      const post = new THREE.BoxGeometry(postSize, h + 0.05, postSize);
      post.translate(p.x, p.y + (h + 0.05) / 2, p.z);
      parts.push(post);
    }
    const infill: THREE.BufferGeometry[] = [];
    for (let i = 0; i + 1 < posts.length; i++) {
      const [a, b] = [posts[i], posts[i + 1]];
      if (e.kind === "board") parts.push(span(a, b, 0.05, h, 0.03));
      else if (e.kind === "rail") {
        for (const y of [h * 0.45, h * 0.85]) parts.push(span(a, b, y - 0.06, y + 0.06, 0.08));
      } else if (e.kind === "wire") {
        for (const y of [h * 0.35, h * 0.6, h * 0.85]) parts.push(span(a, b, y - 0.006, y + 0.006, 0.012));
      } else {
        infill.push(span(a, b, 0.02, h, 0.01));
        parts.push(span(a, b, h - 0.01, h + 0.01, 0.02));
      }
    }
    const merged = mergeGeometries(parts);
    for (const g of parts) g.dispose();
    if (merged) {
      geometries.push(merged);
      const mesh = new THREE.Mesh(merged, wood);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.name = `fence-${e.id}`;
      group.add(mesh);
    }
    if (infill.length) {
      // A deer fence's woven wire: see-through from a distance.
      const net = mergeGeometries(infill);
      for (const g of infill) g.dispose();
      if (net) {
        const mesh = new THREE.MeshStandardMaterial({
          color: "#3d3f3c",
          transparent: true,
          opacity: 0.28,
          depthWrite: false,
          side: THREE.DoubleSide,
        });
        materials.push(mesh);
        geometries.push(net);
        group.add(new THREE.Mesh(net, mesh));
      }
    }
  }
  return {
    group,
    dispose() {
      for (const g of geometries) g.dispose();
      for (const m of materials) m.dispose();
    },
  };
} // prettier-ignore
