import * as THREE from "three";
import { grainTexture } from "./grain";
import {
  editBounds,
  editedHeightAt,
  outline,
  surfaceColorAt,
  type HeightAt,
  type LandEdit,
} from "../terrain/edits";

/**
 * The reshaped ground of the land edits, drawn finer than the land (0.5 m against the grid's
 * ~2.3 m): one patch per edit over everything it touches, on top of the land, which tucks
 * under it. Untouched ground in a patch shows the aerial photo exactly as the land does;
 * ground that was dug or filled shows bare earth, since the photo shows what was there before.
 * Surfaces and driveways show what's laid (a design's colour, not a photo). Ponds get their
 * water.
 */

const EARTH_RADIUS = 6_371_000;
/** Freshly moved earth (no photo of it exists yet): a neutral subsoil brown. */
const EARTH = new THREE.Color("#8a7458");
/** How far below a patch the land under it tucks, metres. */
const TUCK = 0.3;

const drop = (x: number, z: number) => (x * x + z * z) / (2 * EARTH_RADIUS);

export interface EditPatches {
  readonly group: THREE.Group;
  /** The patch surfaces, for picking points on the ground. */
  readonly meshes: THREE.Mesh[];
  /** Each patch's area, [minX, minZ, maxX, maxZ]. */
  readonly bounds: [number, number, number, number][];
  /**
   * Land grid points (n x n over the land's square, `cell` apart) that lie well inside a patch,
   * with the height to tuck each down to: below the lowest patch ground around it.
   */
  tuck(n: number, cell: number): Iterable<[number, number]>;
  setDaylight(level: number): void;
  dispose(): void;
}

interface Patch {
  x0: number;
  z0: number;
  step: number;
  nx: number;
  nz: number;
  /** Drawn heights (with the earth's curvature), (nz + 1) rows of (nx + 1). */
  ys: Float32Array;
}

function patchMaterial(photo: THREE.MeshBasicMaterial): THREE.MeshBasicMaterial {
  const m = new THREE.MeshBasicMaterial({
    map: photo.map,
    color: photo.color.clone(),
    toneMapped: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -2,
  });
  m.onBeforeCompile = (shader) => {
    shader.uniforms.grainMap = { value: grainTexture() };
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        "#include <common>\nattribute vec4 tint;\nvarying vec4 vTint;\nvarying vec3 vGrainPos;",
      )
      .replace(
        "#include <begin_vertex>",
        "#include <begin_vertex>\nvTint = tint;\nvGrainPos = (modelMatrix * vec4(transformed, 1.0)).xyz;",
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        "#include <common>\nuniform sampler2D grainMap;\nvarying vec4 vTint;\nvarying vec3 vGrainPos;",
      )
      .replace(
        "#include <map_fragment>",
        `#include <map_fragment>
        diffuseColor.rgb = mix(diffuseColor.rgb, vTint.rgb * diffuse, vTint.a);
        float grainFade = 1.0 - smoothstep(12.0, 90.0, length(vGrainPos - cameraPosition));
        float g = texture2D(grainMap, vGrainPos.xz / 6.0).r * 0.55
                + texture2D(grainMap, vGrainPos.xz / 1.1).r * 0.45;
        diffuseColor.rgb *= mix(1.0, 0.62 + 0.76 * g, max(grainFade, vTint.a * 0.7));`,
      );
  };
  m.customProgramCacheKey = () => "havenland-land-edit";
  return m;
}

function waterMaterial() {
  return new THREE.MeshStandardMaterial({
    color: "#36606a",
    roughness: 0.08,
    metalness: 0,
    transparent: true,
    opacity: 0.85,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -4,
  });
}

export function buildEditPatches(opts: {
  /** The edits drawn as patches (those that reshape the ground or lay a surface). */
  edits: LandEdit[];
  /** Every edit, for what's laid where. */
  all?: LandEdit[];
  base: HeightAt;
  heightAt: HeightAt;
  radius: number;
  photo: THREE.MeshBasicMaterial;
  shadow: THREE.ShadowMaterial;
}): EditPatches {
  const { edits, base, heightAt, radius: r, photo, shadow } = opts;
  const all = opts.all ?? edits;
  const colors = new Map<string, THREE.Color>();
  const colorOf = (hex: string) => {
    if (!colors.has(hex)) colors.set(hex, new THREE.Color(hex));
    return colors.get(hex)!;
  };
  const group = new THREE.Group();
  group.name = "land-edits";
  const material = patchMaterial(photo);
  const water = waterMaterial();
  const meshes: THREE.Mesh[] = [];
  const bounds: [number, number, number, number][] = [];
  const patches: Patch[] = [];
  const geometries: THREE.BufferGeometry[] = [];

  edits.forEach((e, i) => {
    const before = editedHeightAt(base, edits.slice(0, i));
    const b = editBounds(e, before);
    const x0 = Math.max(-r, b[0]);
    const z0 = Math.max(-r, b[1]);
    const x1 = Math.min(r, b[2]);
    const z1 = Math.min(r, b[3]);
    if (x1 <= x0 || z1 <= z0) return;
    const step = Math.max(0.5, Math.max(x1 - x0, z1 - z0) / 320);
    const nx = Math.ceil((x1 - x0) / step);
    const nz = Math.ceil((z1 - z0) / step);
    const count = (nx + 1) * (nz + 1);
    const pos = new Float32Array(count * 3);
    const uv = new Float32Array(count * 2);
    const tint = new Float32Array(count * 4);
    const ys = new Float32Array(count);
    for (let j = 0; j <= nz; j++) {
      for (let k = 0; k <= nx; k++) {
        const x = Math.min(x1, x0 + k * step);
        const z = Math.min(z1, z0 + j * step);
        const h0 = base(x, z) ?? 0;
        const h = heightAt(x, z) ?? h0;
        const v = j * (nx + 1) + k;
        const y = h - drop(x, z);
        pos.set([x, y, z], v * 3);
        ys[v] = y;
        uv.set([(x + r) / (2 * r), 1 - (z + r) / (2 * r)], v * 2);
        const laid = surfaceColorAt(all, x, z);
        const c = laid ? colorOf(laid) : EARTH;
        const moved = Math.min(1, Math.max(0, (Math.abs(h - h0) - 0.02) / 0.13));
        tint.set([c.r, c.g, c.b, laid ? 1 : moved], v * 4);
      }
    }
    const index: number[] = [];
    for (let j = 0; j < nz; j++) {
      for (let k = 0; k < nx; k++) {
        const a = j * (nx + 1) + k;
        const c = a + nx + 1;
        index.push(a, c, a + 1, a + 1, c, c + 1);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    geo.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
    geo.setAttribute("tint", new THREE.BufferAttribute(tint, 4));
    geo.setIndex(index);
    geo.computeVertexNormals();
    geo.computeBoundingSphere();
    geometries.push(geo);
    const mesh = new THREE.Mesh(geo, material);
    mesh.name = `land-edit-${e.id}`;
    const catcher = new THREE.Mesh(geo, shadow);
    catcher.receiveShadow = true;
    catcher.renderOrder = 1;
    group.add(mesh, catcher);
    meshes.push(mesh);
    bounds.push([x0, z0, x1, z1]);
    patches.push({ x0, z0, step, nx, nz, ys });

    if (e.type === "dig" && e.water_y != null) {
      const ring = outline(e.shape, 72).map(([px, pz]) => new THREE.Vector2(px, -pz));
      const shapeGeo = new THREE.ShapeGeometry(new THREE.Shape(ring)).rotateX(-Math.PI / 2);
      geometries.push(shapeGeo);
      const pond = new THREE.Mesh(shapeGeo, water);
      pond.position.y = e.water_y - drop(e.shape.x, e.shape.z);
      pond.receiveShadow = true;
      pond.name = `pond-${e.id}`;
      group.add(pond);
    }
  });

  return {
    group,
    meshes,
    bounds,
    *tuck(n: number, cell: number) {
      for (const p of patches) {
        const px1 = p.x0 + p.nx * p.step;
        const pz1 = p.z0 + p.nz * p.step;
        const c0 = Math.ceil((p.x0 + cell + r) / cell);
        const c1 = Math.floor((px1 - cell + r) / cell);
        const r0 = Math.ceil((p.z0 + cell + r) / cell);
        const r1 = Math.floor((pz1 - cell + r) / cell);
        for (let row = Math.max(0, r0); row <= Math.min(n - 1, r1); row++) {
          for (let col = Math.max(0, c0); col <= Math.min(n - 1, c1); col++) {
            const x = col * cell - r;
            const z = row * cell - r;
            // The lowest patch ground within a cell of this point: the land's triangles around
            // it reach that far.
            const k0 = Math.max(0, Math.floor((x - cell - p.x0) / p.step));
            const k1 = Math.min(p.nx, Math.ceil((x + cell - p.x0) / p.step));
            const j0 = Math.max(0, Math.floor((z - cell - p.z0) / p.step));
            const j1 = Math.min(p.nz, Math.ceil((z + cell - p.z0) / p.step));
            let lo = Infinity;
            for (let j = j0; j <= j1; j++) {
              for (let k = k0; k <= k1; k++) lo = Math.min(lo, p.ys[j * (p.nx + 1) + k]);
            }
            if (lo < Infinity) yield [row * n + col, lo - TUCK] as [number, number];
          }
        }
      }
    },
    setDaylight(level: number) {
      material.color.setScalar(level);
    },
    dispose() {
      for (const g of geometries) g.dispose();
      material.dispose();
      water.dispose();
    },
  };
}
