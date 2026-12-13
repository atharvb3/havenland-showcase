import * as THREE from "three";
import { treeKey } from "../terrain/thinning";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { LandTrees } from "../api/types";
import { inside, type LandShape } from "../terrain/edits";

/**
 * Trees on the real land (Phase 6): one per crown found in the canopy height map, at its
 * measured height and crown width, coloured from the aerial photo under it. Crowns are
 * leaf-cluster cards (a cut-out leaf texture drawn here), instanced, so thousands of trees
 * cost a few draw calls.
 */

/** Seeded random, so the shared crown shapes are the same every load. */
function rng(seed: number) {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return ((s >>> 0) % 10000) / 10000;
  };
}

/**
 * A leaf-cluster texture: a few hundred small leaves in near-neutral greens on transparent,
 * densest in the middle. The tree's own colour (from the photo) multiplies it.
 */
function leafTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext("2d")!;
  const rand = rng(5);
  for (let i = 0; i < 420; i++) {
    const a = rand() * Math.PI * 2;
    const d = Math.sqrt(rand()) * size * 0.46 * (0.75 + rand() * 0.25);
    const x = size / 2 + Math.cos(a) * d;
    const y = size / 2 + Math.sin(a) * d;
    const len = 7 + rand() * 9;
    // Lighter leaves toward the cluster's edge (lit), darker inside.
    const light = 52 + 30 * (d / (size * 0.46)) + rand() * 14;
    ctx.fillStyle = `hsl(${78 + rand() * 30}, ${18 + rand() * 18}%, ${light}%)`;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rand() * Math.PI);
    ctx.beginPath();
    ctx.ellipse(0, 0, len / 2, len / 5 + rand() * 1.5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/**
 * A unit crown (x, z in about [-1, 1], y in [-1, 1]) made of leaf-cluster cards: rounded, or
 * tiered and tapering (conifers). Each card's normals bend outward from the crown's middle,
 * so the crown shades as one leafy volume (lit on top and toward the sun), as real foliage
 * reads from a distance, while the cut-out leaves break up its outline up close.
 */
function crownGeometry(kind: "round" | "cone", seed: number): THREE.BufferGeometry {
  const rand = rng(seed);
  const pos: number[] = [];
  const nrm: number[] = [];
  const uv: number[] = [];
  const col: number[] = [];
  const index: number[] = [];
  const centre = new THREE.Vector3();
  const out = new THREE.Vector3();
  const u = new THREE.Vector3();
  const v = new THREE.Vector3();
  const corner = new THREE.Vector3();
  const n = new THREE.Vector3();
  const card = (size: number) => {
    // Facing roughly outward, tipped a little at random, spun about its own axis.
    const face = out
      .clone()
      .add(new THREE.Vector3(rand() - 0.5, rand() - 0.5, rand() - 0.5).multiplyScalar(0.9))
      .normalize();
    u.set(0, 1, 0).cross(face);
    if (u.lengthSq() < 1e-4) u.set(1, 0, 0);
    u.normalize().applyAxisAngle(face, rand() * Math.PI * 2);
    v.crossVectors(face, u).normalize();
    const base = pos.length / 3;
    for (const [su, sv] of [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ]) {
      corner
        .copy(centre)
        .addScaledVector(u, (su * size) / 2)
        .addScaledVector(v, (sv * size) / 2);
      pos.push(corner.x, corner.y, corner.z);
      // Bent normal: from the crown's middle through this corner.
      n.set(corner.x, corner.y * 0.8, corner.z)
        .normalize()
        .lerp(out, 0.4)
        .normalize();
      nrm.push(n.x, n.y, n.z);
      uv.push((su + 1) / 2, (sv + 1) / 2);
      // Self-shading: darker low down and deep inside the crown.
      const depth = Math.min(1, Math.hypot(corner.x, corner.y, corner.z));
      const k = (0.5 + 0.5 * ((corner.y + 1) / 2)) * (0.55 + 0.45 * depth);
      col.push(k, k, k);
    }
    index.push(base, base + 1, base + 2, base, base + 2, base + 3);
  };

  if (kind === "round") {
    for (let i = 0; i < 110; i++) {
      // A direction on the sphere, at a depth biased toward the surface.
      const y = rand() * 2 - 1;
      const a = rand() * Math.PI * 2;
      const r = Math.sqrt(1 - y * y);
      out.set(Math.cos(a) * r, y, Math.sin(a) * r);
      const depth = 0.4 + 0.55 * Math.pow(rand(), 0.6);
      centre.copy(out).multiplyScalar(depth);
      centre.y *= 0.92;
      card(0.62 + rand() * 0.3);
    }
  } else {
    for (let i = 0; i < 120; i++) {
      const t = Math.pow(rand(), 0.85); // more cards low down, where the tree is wide
      const y = -0.95 + t * 1.9;
      const radius = (1 - t) * 0.92 + 0.06;
      const a = rand() * Math.PI * 2;
      out.set(Math.cos(a), -0.25, Math.sin(a)).normalize(); // boughs droop a little
      centre.set(
        Math.cos(a) * radius * (0.5 + rand() * 0.5),
        y,
        Math.sin(a) * radius * (0.5 + rand() * 0.5),
      );
      card((0.55 * (1 - t) + 0.22) * (0.8 + rand() * 0.4));
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute("normal", new THREE.Float32BufferAttribute(nrm, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  geo.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  geo.setIndex(index);
  geo.computeBoundingSphere();
  return geo;
}

/** A trunk with a few limbs reaching into the crown; unit height, base at y = 0. */
function trunkGeometry(): THREE.BufferGeometry {
  const parts = [new THREE.CylinderGeometry(0.55, 1, 1, 7, 1, true).translate(0, 0.5, 0)];
  const rand = rng(3);
  for (let i = 0; i < 3; i++) {
    const limb = new THREE.CylinderGeometry(0.25, 0.45, 0.45, 5, 1, true).translate(0, 0.225, 0);
    limb.rotateZ(0.6 + rand() * 0.3).rotateY((i / 3) * Math.PI * 2 + rand());
    limb.translate(0, 0.62 + i * 0.1, 0);
    parts.push(limb);
  }
  const merged = mergeGeometries(parts.map((p) => p.deleteAttribute("uv")))!;
  for (const p of parts) p.dispose();
  return merged;
}

/**
 * How much of the sky's environment light (the blue sky, image-based) reaches leaves and bark.
 * three.js lights every standard material by the scene's environment at the scene's own
 * intensity (a material's envMapIntensity only counts with its own envMap), and at full
 * strength it turns foliage blue-grey; a tree's crown mostly shades itself from the sky.
 */
const LEAF_SKY_LIGHT = 0.12;
const BARK_SKY_LIGHT = 0.15;

function limitSkyLight(
  mat: THREE.MeshStandardMaterial,
  amount: number,
  extra?: (shader: THREE.WebGLProgramParametersWithUniforms) => void,
) {
  const uniform = { value: amount };
  mat.userData.skyLight = uniform;
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.skyLight = uniform;
    shader.fragmentShader = shader.fragmentShader
      .replace("void main() {", "uniform float skyLight;\nvoid main() {")
      .replace(
        "#include <lights_fragment_maps>",
        "#include <lights_fragment_maps>\niblIrradiance *= skyLight;\nradiance *= skyLight;",
      );
    extra?.(shader);
  };
  mat.customProgramCacheKey = () => `havenland-sky-${extra ? "leaves" : "plain"}`;
}

/** How much brighter than the photo the crown's colour is set (see where it's used). */
const TINT_GAIN = 2.4;

/** Average photo colour around (u, v) in [0, 1], from a small copy of the aerial photo. */
function photoSampler(image: CanvasImageSource | undefined) {
  if (!image) return null;
  const size = 1024;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return null;
  ctx.drawImage(image, 0, 0, size, size);
  const data = ctx.getImageData(0, 0, size, size).data;
  return (u: number, v: number, out: THREE.Color) => {
    const cx = Math.round(u * (size - 1));
    const cy = Math.round(v * (size - 1));
    let r = 0;
    let g = 0;
    let b = 0;
    let n = 0;
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const x = Math.min(size - 1, Math.max(0, cx + dx));
        const y = Math.min(size - 1, Math.max(0, cy + dy));
        const i = (y * size + x) * 4;
        r += data[i];
        g += data[i + 1];
        b += data[i + 2];
        n++;
      }
    }
    return out.setRGB(r / n / 255, g / n / 255, b / n / 255, THREE.SRGBColorSpace);
  };
}

/** A building's footprint on the land: centre, half-sizes, and turn (radians about y). With
 * `shape` (a land edit's area), exactly the trees whose trunks stand inside it are cleared. */
export interface Clearing {
  x: number;
  z: number;
  halfW: number;
  halfD: number;
  rotY: number;
  shape?: LandShape;
  /** Exactly these trees (by treeKey of their trunk), for a thinning. */
  keys?: ReadonlySet<string>;
}

/** Whether a tree (trunk at x, z; crown w across) comes out for this clearing. */
export function clears(c: Clearing, x: number, z: number, w: number): boolean {
  if (c.keys) return c.keys.has(treeKey(x, z));
  if (c.shape) return inside(c.shape, x, z);
  const dx = x - c.x;
  const dz = z - c.z;
  const cos = Math.cos(c.rotY);
  const sin = Math.sin(c.rotY);
  const u = dx * cos - dz * sin; // into the building's own axes
  const v = dx * sin + dz * cos;
  // Cleared when the trunk is inside the footprint grown by a metre and half the crown.
  const grow = 1 + w / 2;
  return Math.abs(u) < c.halfW + grow && Math.abs(v) < c.halfD + grow;
}

export interface TreeLayer {
  readonly group: THREE.Group;
  readonly count: number;
  /** Hide the trees standing where buildings are (their crowns would poke through). */
  setClearings(clearings: Clearing[]): void;
  dispose(): void;
}

function treeMaterials() {
  const leafMap = leafTexture();
  const leaves = new THREE.MeshStandardMaterial({
    map: leafMap,
    alphaTest: 0.45,
    side: THREE.DoubleSide,
    roughness: 0.95,
    vertexColors: true,
  });
  limitSkyLight(leaves, LEAF_SKY_LIGHT, (shader) => {
    shader.fragmentShader = shader.fragmentShader
      // Cards seen from behind keep the crown's bent normals (no flip): both sides shade alike.
      .replace(
        "#include <normal_fragment_begin>",
        THREE.ShaderChunk.normal_fragment_begin.replace("normal *= faceDirection;", ""),
      )
      // Far away the texture's small mip levels average the leaves' alpha below the cut-off
      // and whole trees fade out; scale alpha up with the mip level to keep their coverage.
      .replace(
        "#include <map_fragment>",
        `#include <map_fragment>
        vec2 leafTexel = vMapUv * vec2(textureSize(map, 0));
        vec2 leafDx = dFdx(leafTexel);
        vec2 leafDy = dFdy(leafTexel);
        float leafMip = max(0.0, 0.5 * log2(max(dot(leafDx, leafDx), dot(leafDy, leafDy))));
        diffuseColor.a *= 1.0 + leafMip * 0.3;`,
      );
  });
  const bark = new THREE.MeshStandardMaterial({
    color: "#4a3d31",
    roughness: 1,
    side: THREE.DoubleSide,
  });
  limitSkyLight(bark, BARK_SKY_LIGHT);
  return { leaves, bark, leafMap };
}

// One set shared by every placed tree block (they're few; never disposed).
let shared: ReturnType<typeof treeMaterials> & {
  round: THREE.BufferGeometry;
  cone: THREE.BufferGeometry;
  trunk: THREE.BufferGeometry;
};

/**
 * A single tree, built the same way as the land's trees: for the "Tree" block (about 6 m
 * tall, a rounded crown about 4.5 m across), in a leaf green that varies with the seed.
 */
export function standaloneTree(seed: number): THREE.Group {
  shared ??= {
    ...treeMaterials(),
    round: crownGeometry("round", 11),
    cone: crownGeometry("cone", 29),
    trunk: trunkGeometry(),
  };
  const rand = rng(seed * 9973 + 17);
  const h = 5.4 + rand() * 1.2;
  const w = 2 + rand() * 0.6;
  const bottom = h * 0.3;
  const half = (h - bottom) / 2;
  const leaves = shared.leaves.clone();
  leaves.onBeforeCompile = shared.leaves.onBeforeCompile;
  leaves.customProgramCacheKey = shared.leaves.customProgramCacheKey;
  leaves.color
    .set(["#3a5527", "#43602b", "#344c22", "#4b6a2f"][Math.floor(rand() * 4)])
    .multiplyScalar(TINT_GAIN * 0.6);
  const crown = new THREE.Mesh(shared.round, leaves);
  crown.position.y = bottom + half;
  crown.scale.set(w, half, w);
  crown.rotation.y = rand() * Math.PI * 2;
  const trunk = new THREE.Mesh(shared.trunk, shared.bark);
  const girth = 0.06 * h + 0.05;
  trunk.scale.set(girth, bottom + half * 0.6, girth);
  const g = new THREE.Group();
  g.add(trunk, crown);
  return g;
}

export function buildTrees(
  data: LandTrees,
  heightAt: (x: number, z: number) => number | null,
  photo?: CanvasImageSource,
): TreeLayer {
  const trees = data.trees;
  const shapes = { round: crownGeometry("round", 11), cone: crownGeometry("cone", 29) };
  const trunkGeo = trunkGeometry();
  const { leaves, bark, leafMap } = treeMaterials();

  // Split by shape: tall trees with narrow crowns read as conifers, the rest as rounded.
  const isCone = (h: number, w: number) => h >= 7 && w / h < 0.32;
  const counts = { round: 0, cone: 0 };
  for (const [, , h, w] of trees) counts[isCone(h, w) ? "cone" : "round"]++;
  const crowns = {
    round: new THREE.InstancedMesh(shapes.round, leaves, Math.max(1, counts.round)),
    cone: new THREE.InstancedMesh(shapes.cone, leaves, Math.max(1, counts.cone)),
  };
  const trunks = new THREE.InstancedMesh(trunkGeo, bark, Math.max(1, trees.length));

  const sample = photoSampler(photo);
  const r = data.radius_m;
  const rand = rng(7);
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  const pos = new THREE.Vector3();
  const scale = new THREE.Vector3();
  const color = new THREE.Color();
  const base = new THREE.Color("#46532c");
  const used = { round: 0, cone: 0 };
  let t = 0;
  // Each tree's instances, so a clearing can hide it and later put it back.
  const placed: {
    x: number;
    z: number;
    w: number;
    crown: THREE.InstancedMesh;
    ci: number;
    cm: THREE.Matrix4;
    ti: number;
    tm: THREE.Matrix4;
  }[] = [];
  for (const [x, z, h, w] of trees) {
    const ground = heightAt(x, z);
    if (ground === null) continue;
    const kind = isCone(h, w) ? "cone" : "round";
    q.setFromAxisAngle(up, rand() * Math.PI * 2);
    // Crown from near the ground (shrubs and small trees), ~25% of the height (bigger rounded
    // trees) or ~15% (conifers), up to the top.
    const bottom = h * (kind === "cone" ? 0.15 : h < 5 ? 0.08 : 0.25);
    const half = (h - bottom) / 2;
    pos.set(x, ground + bottom + half, z);
    scale.set(w, half, w);
    crowns[kind].setMatrixAt(used[kind], m.compose(pos, q, scale));
    const cm = m.clone();
    // The photo shows the crown from above, already lit; the 3D crown is lit again, through a
    // leaf texture and its own shading that together pass about a third of the light. Scale
    // the photo's colour up to match, so a sunlit crown top looks like the photo, leaning green
    // where the photo shows ground through a thin canopy.
    if (sample) {
      sample((x + r) / (2 * r), (z + r) / (2 * r), color);
      color.lerp(base, 0.3).multiplyScalar(TINT_GAIN);
    } else {
      color.copy(base).multiplyScalar(TINT_GAIN);
    }
    color.offsetHSL(0, 0, (rand() - 0.5) * 0.06);
    crowns[kind].setColorAt(used[kind], color);
    used[kind]++;

    const girth = Math.min(0.06 * h + 0.05, 0.6);
    pos.set(x, ground - 0.2, z);
    scale.set(girth, bottom + half * 0.6 + 0.2, girth);
    trunks.setMatrixAt(t, m.compose(pos, q, scale));
    placed.push({ x, z, w, crown: crowns[kind], ci: used[kind] - 1, cm, ti: t, tm: m.clone() });
    t++;
  }
  crowns.round.count = used.round;
  crowns.cone.count = used.cone;
  trunks.count = t;

  const group = new THREE.Group();
  group.name = "trees";
  for (const mesh of [crowns.round, crowns.cone, trunks]) {
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.computeBoundingSphere();
    group.add(mesh);
  }
  const hidden = new THREE.Matrix4().makeScale(0, 0, 0);
  return {
    group,
    count: t,
    setClearings(clearings) {
      for (const p of placed) {
        const gone = clearings.some((c) => clears(c, p.x, p.z, p.w));
        p.crown.setMatrixAt(p.ci, gone ? hidden : p.cm);
        trunks.setMatrixAt(p.ti, gone ? hidden : p.tm);
      }
      for (const mesh of [crowns.round, crowns.cone, trunks])
        mesh.instanceMatrix.needsUpdate = true;
    },
    dispose() {
      shapes.round.dispose();
      shapes.cone.dispose();
      trunkGeo.dispose();
      leaves.dispose();
      leafMap.dispose();
      bark.dispose();
      for (const mesh of [crowns.round, crowns.cone, trunks]) mesh.dispose();
    },
  };
}
