import * as THREE from "three";
import { Line2 } from "three/examples/jsm/lines/Line2.js";
import { LineGeometry } from "three/examples/jsm/lines/LineGeometry.js";
import { LineMaterial } from "three/examples/jsm/lines/LineMaterial.js";

/**
 * A parcel boundary standing on the land: a translucent curtain that fades upward from a
 * bright line along the ground, plus a post at each corner. The ground line keeps a fixed
 * width on screen, so the boundary reads from high above as well as up close. Points are [x, z] in the land
 * frame (metres east, south of the site point); heights come from the land under them.
 */

const HEIGHT_M = 2.2;
const STEP_M = 3; // ground samples along each edge, so the line follows hills and gullies
const COLOR = "#e0a548";

/** Points along the closed ring, at most STEP_M apart, each with its ground height. */
export function sampleRing(
  ring: [number, number][],
  heightAt: (x: number, z: number) => number | null,
): THREE.Vector3[] {
  const out: THREE.Vector3[] = [];
  for (let i = 0; i < ring.length; i++) {
    const [x1, z1] = ring[i];
    const [x2, z2] = ring[(i + 1) % ring.length];
    const steps = Math.max(1, Math.ceil(Math.hypot(x2 - x1, z2 - z1) / STEP_M));
    for (let s = 0; s < steps; s++) {
      const x = x1 + ((x2 - x1) * s) / steps;
      const z = z1 + ((z2 - z1) * s) / steps;
      out.push(new THREE.Vector3(x, heightAt(x, z) ?? 0, z));
    }
  }
  if (out.length) out.push(out[0].clone()); // close the curtain
  return out;
}

function fadeTexture(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 1;
  canvas.height = 64;
  const ctx = canvas.getContext("2d")!;
  // An alpha map is read from the green channel: white is opaque, black clear.
  const g = ctx.createLinearGradient(0, 64, 0, 0); // bottom → top
  g.addColorStop(0, "rgb(255,255,255)");
  g.addColorStop(0.06, "rgb(190,190,190)");
  g.addColorStop(0.12, "rgb(82,82,82)");
  g.addColorStop(1, "rgb(0,0,0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 1, 64);
  const tex = new THREE.CanvasTexture(canvas);
  return tex;
}

export interface BoundaryLayer {
  group: THREE.Group;
  dispose(): void;
}

export function buildBoundary(
  ring: [number, number][],
  heightAt: (x: number, z: number) => number | null,
): BoundaryLayer {
  const pts = sampleRing(ring, heightAt);
  const pos: number[] = [];
  const uv: number[] = [];
  const index: number[] = [];
  let along = 0;
  pts.forEach((p, i) => {
    if (i) along += p.distanceTo(pts[i - 1]);
    pos.push(p.x, p.y, p.z, p.x, p.y + HEIGHT_M, p.z);
    uv.push(along, 0, along, 1);
    if (i) {
      const a = (i - 1) * 2;
      index.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
    }
  });
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(index);
  geo.computeBoundingSphere();

  const fade = fadeTexture();
  const curtainMat = new THREE.MeshBasicMaterial({
    color: COLOR,
    alphaMap: fade,
    transparent: true,
    side: THREE.DoubleSide,
    depthWrite: false,
    toneMapped: false,
    fog: false,
  });
  const curtain = new THREE.Mesh(geo, curtainMat);
  curtain.name = "parcel-boundary";
  curtain.renderOrder = 3;

  const postGeo = new THREE.CylinderGeometry(0.09, 0.09, HEIGHT_M, 8).translate(0, HEIGHT_M / 2, 0);
  const postMat = new THREE.MeshStandardMaterial({ color: COLOR, roughness: 0.6 });
  const posts = new THREE.InstancedMesh(postGeo, postMat, ring.length);
  const m = new THREE.Matrix4();
  ring.forEach(([x, z], i) => posts.setMatrixAt(i, m.makeTranslation(x, heightAt(x, z) ?? 0, z)));
  posts.castShadow = true;

  // A line a little above the ground (clear of the terrain mesh's own triangles).
  const lineGeo = new LineGeometry();
  lineGeo.setPositions(pts.flatMap((p) => [p.x, p.y + 0.35, p.z]));
  const lineMat = new LineMaterial({ color: COLOR, linewidth: 3, toneMapped: false });
  const line = new Line2(lineGeo, lineMat);
  line.computeLineDistances();
  const size = new THREE.Vector2();
  line.onBeforeRender = (renderer) => {
    renderer.getSize(size);
    lineMat.resolution.copy(size);
  };

  const group = new THREE.Group();
  group.name = "parcel";
  group.add(curtain, posts, line);
  return {
    group,
    dispose() {
      geo.dispose();
      fade.dispose();
      curtainMat.dispose();
      postGeo.dispose();
      postMat.dispose();
      posts.dispose();
      lineGeo.dispose();
      lineMat.dispose();
    },
  };
}
