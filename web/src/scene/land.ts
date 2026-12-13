import * as THREE from "three";
import { gridHeightAt, loadHeights } from "../terrain/grid";
import { DRACOLoader } from "three/examples/jsm/loaders/DRACOLoader.js";
import { TilesRenderer } from "3d-tiles-renderer";
import {
  GLTFExtensionsPlugin,
  GoogleCloudAuthPlugin,
  ReorientationPlugin,
  TileCompressionPlugin,
  TilesFadePlugin,
} from "3d-tiles-renderer/plugins";
import { apiUrl } from "../api/client";
import type { Land, LandTrees } from "../api/types";
import { buildTrees, type Clearing, type TreeLayer } from "./trees";
import { buildEditPatches, type EditPatches } from "./landEdits";
import { buildFences, type FenceLayer } from "./fences";
import { buildPadWalls, type PadWallLayer } from "./padWalls";
import { buildDecks, type DeckLayer } from "./decks";
import { thinTrees, treeKey } from "../terrain/thinning";
import { addGroundGrain } from "./grain";
import {
  clearsTrees,
  editedHeightAt,
  plantPoints,
  shapesGround,
  type FenceEdit,
  type LevelEdit,
  type ThinEdit,
  type DeckEdit,
  type LandEdit,
} from "../terrain/edits";
import { clears } from "./trees";

/**
 * The real land around a site, in the 3D view's local frame: metres, x = east, y = up,
 * z = south, origin at the site point with the ground there at y = 0.
 */
export interface LandLayer {
  readonly kind: "google" | "usgs";
  readonly group: THREE.Object3D;
  /** Half-width of the area with full detail, in metres. */
  readonly radius: number;
  /** Ground height under (x, z), or null outside the land. */
  heightAt(x: number, z: number): number | null;
  /** Where a ray hits the ground, or null. */
  raycast(raycaster: THREE.Raycaster): THREE.Vector3 | null;
  /** Data credits that must stay visible. */
  attributions(): string[];
  /** Add a coarser ring of land around what's there (free path), out toward the horizon. */
  addRing?(info: Land): Promise<void>;
  /** Stand the parcel's trees on it (free path). */
  addTrees?(data: LandTrees): void;
  /** The trees standing on it, as loaded ([east, south, height, crown radius]), if any. */
  trees?(): LandTrees | null;
  /** Building footprints: trees standing there are hidden. */
  setClearings?(clearings: Clearing[]): void;
  /** Reshape the ground (free path): pads, ponds, berms, clearings. heightAt and grid follow. */
  setEdits?(edits: LandEdit[]): void;
  /** The ground as the elevation data has it, before any edits (free path). */
  baseHeightAt?(x: number, z: number): number | null;
  /** How bright the daylight is, 0 (night) to 1 (full sun), for land drawn from photos. */
  setDaylight?(level: number): void;
  /** The parcel square's elevation grid (free path): n x n heights, row 0 north. */
  grid?(): { heights: Float32Array; n: number; radius: number; base: number; source: string };
  /** An image tinted over the parcel square (e.g. a slope map), or null to clear it. */
  setOverlay?(image: ImageData | null): void;
  /** Per-frame work (streaming tiles). */
  update?(camera: THREE.Camera, renderer: THREE.WebGLRenderer): void;
  dispose(): void;
}

// --- Free path: USGS elevation + aerial photos, in rings ----------------------------------

const EARTH_RADIUS = 6_371_000;
/**
 * How far a square's skirt hangs down, hiding seams with the coarser ring around it: at least
 * 60 m, more for coarse grids (the ring outside is coarser still, so it can sit further off).
 */
const skirtDepth = (r: number, n: number) => Math.max(60, ((2 * r) / (n - 1)) * 8);

/**
 * Terrain grid of n x n heights over a square of half-width r (row 0 north), relative to
 * `base`, with the earth's curvature applied so far rings fall away to a real horizon.
 */
function terrainGeometry(heights: Float32Array, n: number, r: number, base: number) {
  const geo = new THREE.PlaneGeometry(2 * r, 2 * r, n - 1, n - 1).rotateX(-Math.PI / 2);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    pos.setY(i, heights[i] - base - (x * x + z * z) / (2 * EARTH_RADIUS));
  }
  geo.computeVertexNormals();
  geo.computeBoundingBox();
  geo.computeBoundingSphere();
  return geo;
}

/** A wall hanging down from the grid's outer edge, coloured by the photo's edge pixels. */
function skirtGeometry(terrain: THREE.BufferGeometry, n: number, depth: number) {
  const pos = terrain.attributes.position as THREE.BufferAttribute;
  const uv = terrain.attributes.uv as THREE.BufferAttribute;
  const ring: number[] = [];
  for (let c = 0; c < n - 1; c++) ring.push(c); // north edge, west to east
  for (let r = 0; r < n - 1; r++) ring.push(r * n + n - 1); // east edge, north to south
  for (let c = n - 1; c > 0; c--) ring.push((n - 1) * n + c); // south edge, east to west
  for (let r = n - 1; r > 0; r--) ring.push(r * n); // west edge, south to north
  ring.push(0);
  const p: number[] = [];
  const t: number[] = [];
  for (const i of ring) {
    p.push(pos.getX(i), pos.getY(i), pos.getZ(i), pos.getX(i), pos.getY(i) - depth, pos.getZ(i));
    t.push(uv.getX(i), uv.getY(i), uv.getX(i), uv.getY(i));
  }
  const index: number[] = [];
  for (let k = 0; k < ring.length - 1; k++) {
    const a = 2 * k;
    index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(p, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(t, 2));
  geo.setIndex(index);
  return geo;
}

/** Clip planes that cut away the square of half-width h (where a finer ring already is). */
function holePlanes(h: number) {
  return [
    new THREE.Plane(new THREE.Vector3(1, 0, 0), -h),
    new THREE.Plane(new THREE.Vector3(-1, 0, 0), -h),
    new THREE.Plane(new THREE.Vector3(0, 0, 1), -h),
    new THREE.Plane(new THREE.Vector3(0, 0, -1), -h),
  ];
}

/**
 * Aerial photos already hold real sunlight and shading, so the land shows them unlit in their
 * true colours (dimmed only toward dusk); new buildings' shadows are laid on by a separate
 * shadow-catching mesh.
 */
async function photoMaterial(info: Land): Promise<THREE.MeshBasicMaterial> {
  const material = new THREE.MeshBasicMaterial({
    color: "#8f8a76",
    toneMapped: false,
    side: THREE.DoubleSide, // (the near square's skirt is seen from outside and in)
  });
  if (info.imagery) {
    const tex = await new THREE.TextureLoader().loadAsync(apiUrl(info.imagery.url));
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 16;
    material.map = tex;
    material.color.set("#ffffff");
  }
  return material;
}

export async function createUsgsLand(info: Land): Promise<LandLayer> {
  const n = info.dem.n;
  const r = info.radius_m;
  const heights = await loadHeights(info);
  const base = info.dem.center_m;

  const geo = terrainGeometry(heights, n, r, base);
  const material = await photoMaterial(info);
  addGroundGrain(material);
  const terrain = new THREE.Mesh(geo, material);
  terrain.name = "land";
  const skirt = new THREE.Mesh(skirtGeometry(geo, n, skirtDepth(r, n)), material);
  // Shadows of buildings and trees, darkening the photo underneath.
  const shadows = new THREE.Mesh(
    geo,
    new THREE.ShadowMaterial({
      opacity: 0.45,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -4,
    }),
  );
  shadows.receiveShadow = true;
  shadows.renderOrder = 1;

  const group = new THREE.Group();
  group.add(terrain, skirt, shadows);
  const materials: THREE.MeshBasicMaterial[] = [material];
  const disposables: { dispose(): void }[] = [geo, skirt.geometry, shadows.material, material];
  const credits = new Set([`Elevation: ${info.dem.source}`]);
  if (info.imagery) credits.add(`Imagery: ${info.imagery.source}`);
  let inner = r; // half-width already covered by finer land
  let treeLayer: TreeLayer | null = null;
  let treeData: LandTrees | null = null;
  let clearings: Clearing[] = [];
  let level = 1;

  const baseHeightAt = gridHeightAt(heights, n, r, base);
  let heightAt = baseHeightAt;
  // Land edits: the edited grid for the analyses, fine patches for the 3D view.
  let edited: Float32Array | null = null;
  let patches: EditPatches | null = null;
  let fenceLayer: FenceLayer | null = null;
  let wallLayer: PadWallLayer | null = null;
  let deckLayer: DeckLayer | null = null;
  let editClearings: Clearing[] = [];
  // Trees planted by the edits, drawn like the land's own trees.
  let planted: LandTrees["trees"] = [];
  let plantedLayer: TreeLayer | null = null;
  const restingY = Float32Array.from({ length: n * n }, (_, i) =>
    (geo.attributes.position as THREE.BufferAttribute).getY(i),
  );
  let thinEdits: ThinEdit[] = [];
  const applyTreeClearings = () => {
    const thinned: Clearing[] = thinEdits.flatMap((e) => {
      if (!treeData) return [];
      const out = thinTrees(treeData.trees, e.shape, e.gap_m);
      const keys = new Set(
        [...out].map((i) => treeKey(treeData!.trees[i][0], treeData!.trees[i][1])),
      );
      return [{ x: e.shape.x, z: e.shape.z, halfW: 0, halfD: 0, rotY: 0, keys }];
    });
    editClearings = [...editClearings.filter((c) => !c.keys), ...thinned];
    treeLayer?.setClearings([...clearings, ...editClearings]);
    plantedLayer?.setClearings(clearings); // planted trees give way to buildings only
  };

  let overlay: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial> | null = null;

  return {
    kind: "usgs",
    group,
    radius: r,
    heightAt: (x, z) => heightAt(x, z),
    grid: () => ({ heights: edited ?? heights, n, radius: r, base, source: info.dem.source }),
    baseHeightAt,
    setEdits(edits: LandEdit[]) {
      if (patches) {
        group.remove(patches.group);
        patches.dispose();
        patches = null;
      }
      const pos = geo.attributes.position as THREE.BufferAttribute;
      const shaping = edits.filter(shapesGround);
      // Patches over everything that reshapes the ground or lays a surface on it.
      const drawn = edits.filter((e) => shapesGround(e) || e.type === "surface");
      heightAt = editedHeightAt(baseHeightAt, shaping);
      editClearings = edits.flatMap((e) => {
        const shape = clearsTrees(e, baseHeightAt);
        if (!shape) return [];
        return [
          {
            x: shape.x,
            z: shape.z,
            halfW: shape.w / 2,
            halfD: shape.d / 2,
            rotY: shape.rot,
            shape,
          },
        ];
      });
      thinEdits = edits.filter((e): e is ThinEdit => e.type === "thin");
      applyTreeClearings();
      if (plantedLayer) {
        group.remove(plantedLayer.group);
        plantedLayer.dispose();
        plantedLayer = null;
      }
      planted = edits.flatMap((e) => (e.type === "plant" ? plantPoints(e) : []));
      if (planted.length) {
        plantedLayer = buildTrees(
          {
            lat: 0,
            lon: 0,
            radius_m: r,
            retrieved_at: "",
            source: "planted",
            trees: planted,
            note: null,
          },
          (x, z) => heightAt(x, z),
        );
        plantedLayer.setClearings(clearings);
        group.add(plantedLayer.group);
      }
      if (fenceLayer) {
        group.remove(fenceLayer.group);
        fenceLayer.dispose();
        fenceLayer = null;
      }
      const fences = edits.filter((e): e is FenceEdit => e.type === "fence");
      if (fences.length) {
        fenceLayer = buildFences(fences, (x, z) => heightAt(x, z));
        group.add(fenceLayer.group);
      }
      if (wallLayer) {
        group.remove(wallLayer.group);
        wallLayer.dispose();
        wallLayer = null;
      }
      if (deckLayer) {
        group.remove(deckLayer.group);
        deckLayer.dispose();
        deckLayer = null;
      }
      const decks = edits.filter((e): e is DeckEdit => e.type === "deck");
      if (decks.length) {
        deckLayer = buildDecks(decks, (x, z) => heightAt(x, z));
        group.add(deckLayer.group);
      }
      const walled = edits.filter((e): e is LevelEdit => e.type === "level" && !!e.walls?.length);
      if (walled.length) {
        wallLayer = buildPadWalls(walled, (x, z) => heightAt(x, z));
        group.add(wallLayer.group);
      }
      if (!drawn.length) {
        edited = null;
        for (let i = 0; i < n * n; i++) pos.setY(i, restingY[i]);
      } else {
        patches = buildEditPatches({
          edits: drawn,
          all: edits,
          base: baseHeightAt,
          heightAt,
          radius: r,
          photo: material,
          shadow: shadows.material as THREE.ShadowMaterial,
        });
        group.add(patches.group);
        // The analyses' grid: every grid point under an edit, edited.
        edited = Float32Array.from(heights);
        const cell = (2 * r) / (n - 1);
        for (const b of patches.bounds) {
          const c0 = Math.max(0, Math.floor((b[0] + r) / cell));
          const c1 = Math.min(n - 1, Math.ceil((b[2] + r) / cell));
          const r0 = Math.max(0, Math.floor((b[1] + r) / cell));
          const r1 = Math.min(n - 1, Math.ceil((b[3] + r) / cell));
          for (let row = r0; row <= r1; row++) {
            for (let col = c0; col <= c1; col++) {
              const h = heightAt(col * cell - r, row * cell - r);
              if (h != null) edited[row * n + col] = h + base;
            }
          }
        }
        // The coarse land tucks under the patches, so the finer edited ground shows on top.
        for (let i = 0; i < n * n; i++) pos.setY(i, restingY[i]);
        const low = new Map<number, number>();
        for (const [i, below] of patches.tuck(n, cell))
          low.set(i, Math.min(low.get(i) ?? Infinity, below));
        for (const [i, below] of low) pos.setY(i, Math.min(restingY[i], below));
      }
      pos.needsUpdate = true;
      geo.computeBoundingSphere();
    },
    setOverlay(image) {
      if (overlay) {
        group.remove(overlay);
        overlay.material.map?.dispose();
        overlay.material.dispose();
        overlay = null;
      }
      if (!image) return;
      const tex = new THREE.DataTexture(image.data, image.width, image.height);
      tex.flipY = true; // the image's row 0 is north, the geometry's uv v = 1 is north
      tex.colorSpace = THREE.SRGBColorSpace;
      // One pixel per grid point stays crisp cells; finer images (the soil map) smooth.
      tex.magFilter = image.width > n ? THREE.LinearFilter : THREE.NearestFilter;
      tex.minFilter = image.width > n ? THREE.LinearFilter : THREE.NearestFilter;
      tex.needsUpdate = true;
      overlay = new THREE.Mesh(
        geo,
        new THREE.MeshBasicMaterial({
          map: tex,
          transparent: true,
          depthWrite: false,
          toneMapped: false,
          polygonOffset: true,
          polygonOffsetFactor: -2,
          polygonOffsetUnits: -8,
        }),
      );
      overlay.renderOrder = 2;
      group.add(overlay);
    },
    raycast: (raycaster) =>
      raycaster.intersectObjects(patches ? [terrain, ...patches.meshes] : [terrain], false)[0]
        ?.point ?? null,
    attributions: () => [...credits],
    async addRing(ring: Land) {
      const ringHeights = await loadHeights(ring);
      const ringGeo = terrainGeometry(ringHeights, ring.dem.n, ring.radius_m, base);
      const ringMat = await photoMaterial(ring);
      // The ring tucks one of its cells under the finer land and sits a little lower, so the
      // finer land (and its skirt) always covers the join: no see-through cracks.
      const cell = (2 * ring.radius_m) / (ring.dem.n - 1);
      ringMat.clippingPlanes = holePlanes(inner - cell);
      ringMat.clipIntersection = true; // cut only where inside all four planes: the hole
      ringMat.color.multiplyScalar(level);
      const mesh = new THREE.Mesh(ringGeo, ringMat);
      mesh.name = "land-ring";
      mesh.position.y = -0.1 * cell;
      const ringSkirt = new THREE.Mesh(
        skirtGeometry(ringGeo, ring.dem.n, skirtDepth(ring.radius_m, ring.dem.n)),
        ringMat,
      );
      ringSkirt.position.y = mesh.position.y;
      group.add(mesh, ringSkirt);
      materials.push(ringMat);
      disposables.push(ringGeo, ringSkirt.geometry, ringMat);
      inner = ring.radius_m;
      credits.add(`Elevation: ${ring.dem.source}`);
      if (ring.imagery) credits.add(`Imagery: ${ring.imagery.source}`);
    },
    // The trees standing now: the mapped ones not cleared by an edit, and the planted ones.
    trees: () => {
      if (!treeData && !planted.length) return null;
      const standing = (treeData?.trees ?? []).filter(
        ([x, z, , w]) => !editClearings.some((c) => clears(c, x, z, w)),
      );
      const source = [
        treeData?.source,
        planted.length ? "planted trees drawn at a typical mature size" : null,
      ]
        .filter(Boolean)
        .join("; ");
      return treeData
        ? { ...treeData, source, trees: [...standing, ...planted] }
        : { lat: 0, lon: 0, radius_m: r, retrieved_at: "", source, trees: planted, note: null };
    },
    addTrees(data: LandTrees) {
      if (!data.trees.length) return;
      treeData = data;
      treeLayer = buildTrees(data, baseHeightAt, material.map?.image as CanvasImageSource);
      applyTreeClearings();
      group.add(treeLayer.group);
      disposables.push(treeLayer);
      credits.add(`Trees: ${data.source}, heights estimated`);
    },
    setClearings(next: Clearing[]) {
      clearings = next;
      applyTreeClearings();
    },
    setDaylight(next: number) {
      if (Math.abs(next - level) < 0.005) return;
      level = next;
      for (const m of materials) m.color.setScalar(m.map ? level : 0.56 * level);
      patches?.setDaylight(level);
    },
    dispose() {
      patches?.dispose();
      plantedLayer?.dispose();
      fenceLayer?.dispose();
      wallLayer?.dispose();
      deckLayer?.dispose();
      for (const d of disposables) d.dispose();
      for (const m of materials) m.map?.dispose();
    },
  };
}

// --- Google Photorealistic 3D Tiles -----------------------------------------------------------

const RAD = Math.PI / 180;

export function createGoogleLand(
  apiKey: string,
  lat: number,
  lon: number,
  onFail?: (why: string) => void,
): LandLayer {
  const tiles = new TilesRenderer();
  // If the root tileset can't load (bad key, API not enabled, quota), nothing will stream:
  // let the caller fall back. (Root errors come with tile: null; a single tile failing later
  // is just a missing patch.)
  tiles.addEventListener("load-error", (e: { tile: unknown; error?: Error }) => {
    if (e.tile === null) onFail?.(e.error?.message ?? "Google refused the tiles request");
  });
  tiles.registerPlugin(new GoogleCloudAuthPlugin({ apiToken: apiKey, autoRefreshToken: true }));
  const draco = new DRACOLoader().setDecoderPath("/draco/");
  tiles.registerPlugin(new GLTFExtensionsPlugin({ dracoLoader: draco }));
  tiles.registerPlugin(new TileCompressionPlugin());
  tiles.registerPlugin(new TilesFadePlugin());
  // Put the site point at the origin with +y up; the ground offset is found by raycasting below.
  tiles.registerPlugin(
    new ReorientationPlugin({
      lat: lat * RAD,
      lon: lon * RAD,
      height: 0,
      up: "+y",
      recenter: true,
    }),
  );
  tiles.errorTarget = 6; // sharper than the default where it matters (close to the camera)

  const holder = new THREE.Group();
  holder.add(tiles.group);
  let grounded = false;
  const down = new THREE.Raycaster();
  const below = new THREE.Vector3(0, -1, 0);

  const castDown = (x: number, z: number): THREE.Vector3 | null => {
    down.set(new THREE.Vector3(x, 5000, z), below);
    down.firstHitOnly = true;
    return down.intersectObject(tiles.group, true)[0]?.point ?? null;
  };

  // Google's textures are photos with real sunlight baked in: show them unlit in their true
  // colours (dimmed toward dusk) like the free land, with a shadow-catching copy of each tile
  // so new buildings still cast shadows onto the city or hillside.
  const photoMats = new Set<THREE.MeshBasicMaterial>();
  const shadowMat = new THREE.ShadowMaterial({
    opacity: 0.45,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -4,
  });
  let level = 1;
  tiles.addEventListener("load-model", ({ scene }: { scene: THREE.Object3D }) => {
    const meshes: THREE.Mesh[] = [];
    scene.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) meshes.push(o as THREE.Mesh);
    });
    for (const mesh of meshes) {
      const old = mesh.material as THREE.MeshStandardMaterial | THREE.MeshBasicMaterial;
      const photo = new THREE.MeshBasicMaterial({ map: old.map ?? null, toneMapped: false });
      photo.color.setScalar(level);
      old.dispose(); // (disposing a material leaves its texture, now the new one's)
      mesh.material = photo;
      photoMats.add(photo);
      const catcher = new THREE.Mesh(mesh.geometry, shadowMat);
      catcher.receiveShadow = true;
      catcher.renderOrder = 1;
      mesh.add(catcher);
    }
  });
  tiles.addEventListener("dispose-model", ({ scene }: { scene: THREE.Object3D }) => {
    scene.traverse((o) => {
      const m = (o as THREE.Mesh).material;
      if (m instanceof THREE.MeshBasicMaterial) photoMats.delete(m);
    });
  });

  return {
    kind: "google",
    group: holder,
    radius: 1500,
    heightAt(x, z) {
      return castDown(x, z)?.y ?? null;
    },
    raycast: (raycaster) => raycaster.intersectObject(tiles.group, true)[0]?.point ?? null,
    attributions() {
      const out = ["Google"];
      for (const a of tiles.getAttributions()) {
        if (a.type === "string" && typeof a.value === "string") out.push(a.value);
      }
      return [...new Set(out)];
    },
    update(camera, renderer) {
      tiles.setCamera(camera);
      tiles.setResolutionFromRenderer(camera, renderer);
      camera.updateMatrixWorld();
      tiles.update();
      // The reoriented tileset sits at ellipsoid height 0; lift it so the site's ground is y = 0.
      if (!grounded) {
        const hit = castDown(0, 0);
        if (hit) {
          tiles.group.position.y -= hit.y;
          grounded = true;
        }
      }
    },
    setDaylight(next: number) {
      if (Math.abs(next - level) < 0.005) return;
      level = next;
      for (const m of photoMats) m.color.setScalar(level);
    },
    dispose() {
      tiles.dispose();
      draco.dispose();
      shadowMat.dispose();
    },
  };
}

declare module "three" {
  interface Raycaster {
    firstHitOnly?: boolean;
  }
}
