import * as THREE from "three";
import { apiUrl } from "../api/client";

/**
 * Photo-scanned PBR materials from Poly Haven (CC0), downloaded by pipeline/fetch_assets.py.
 * Geometry UVs are in metres, so each texture repeats at its real-world size. Without the
 * downloads every material falls back to a plain, plausible colour.
 */

interface TextureEntry {
  id: string;
  size_m: [number, number];
  files: { map?: string; normal?: string; arm?: string };
}

export interface ModelEntry {
  id: string;
  name: string;
  url: string;
  /** Width (x), depth, height in metres. */
  size_m: [number, number, number];
}

interface Manifest {
  textures: Record<string, TextureEntry>;
  models: Record<string, ModelEntry>;
}

const FALLBACK: Record<string, string> = {
  cedar_siding: "#9b6b45",
  weathered_siding: "#8c8579",
  black_planks: "#26272a",
  white_planks: "#e9e6dd",
  stucco: "#e7e2d6",
  brick: "#9a5543",
  concrete: "#a8a59e",
  corrugated_metal: "#9ba3a6",
  standing_seam: "#3e4448",
  slate: "#4b4f55",
  clay_tile: "#a5583c",
  oak_floor: "#b38a5b",
  plank_floor: "#a7804f",
  tile_floor: "#d8d4cc",
  terrazzo: "#dcd8cf",
  concrete_floor: "#9d9b95",
  plaster: "#efece5",
  deck: "#8a6a4a",
  linen: "#d9d2c4",
  leather: "#6b4a34",
};

/**
 * Per-material adjustments for the downloaded photos: a multiply colour (tames over-bright or
 * over-saturated scans under ACES tone mapping), and "grey" to drop a scan's own colour first
 * (Poly Haven's standing-seam sheet is red; real ones here are mostly charcoal or galvanised).
 */
const ADJUST: Record<string, { tint?: string; grey?: boolean }> = {
  standing_seam: { tint: "#4b5157", grey: true },
  concrete: { tint: "#b8b5ae" },
  cedar_siding: { tint: "#dcc6ae" },
  terrazzo: { tint: "#e6e2da" },
  gravel: { tint: "#9e968a" },
};

function desaturate(t: THREE.Texture) {
  const img = t.image as HTMLImageElement | undefined;
  if (!img?.width) return;
  const canvas = document.createElement("canvas");
  canvas.width = img.width;
  canvas.height = img.height;
  const ctx = canvas.getContext("2d")!;
  ctx.drawImage(img, 0, 0);
  const data = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const px = data.data;
  for (let i = 0; i < px.length; i += 4) {
    const l = 0.2126 * px[i] + 0.7152 * px[i + 1] + 0.0722 * px[i + 2];
    px[i] = px[i + 1] = px[i + 2] = l;
  }
  ctx.putImageData(data, 0, 0);
  t.image = canvas;
  t.needsUpdate = true;
}

let manifest: Promise<Manifest | null> | null = null;

export function loadManifest(): Promise<Manifest | null> {
  manifest ??= fetch(apiUrl("/files/assets/manifest.json"))
    .then((r) => (r.ok ? (r.json() as Promise<Manifest>) : null))
    .catch(() => null);
  return manifest;
}

const loader = new THREE.TextureLoader();
const cache = new Map<string, THREE.MeshStandardMaterial | THREE.MeshPhysicalMaterial>();

function tex(url: string, size: [number, number], color: boolean, grey = false): THREE.Texture {
  const t = loader.load(apiUrl(url), grey ? desaturate : undefined);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(1 / size[0], 1 / size[1]);
  t.anisotropy = 8;
  if (color) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** A shared material for a key (e.g. "cedar_siding"). Textures fill in once loaded. */
export function material(key: string): THREE.MeshStandardMaterial | THREE.MeshPhysicalMaterial {
  const hit = cache.get(key);
  if (hit) return hit;
  if (key === "glass") {
    const glass = new THREE.MeshPhysicalMaterial({
      color: "#dbe8ec",
      roughness: 0.04,
      metalness: 0,
      transparent: true,
      opacity: 0.22,
      envMapIntensity: 1.6,
      depthWrite: false,
    });
    cache.set(key, glass);
    return glass;
  }
  if (key === "aluminium" || key === "steel") {
    const metal = new THREE.MeshStandardMaterial({
      color: key === "steel" ? "#c9ccce" : "#8f969b",
      roughness: 0.35,
      metalness: 0.9,
    });
    cache.set(key, metal);
    return metal;
  }
  const m = new THREE.MeshStandardMaterial({
    color: FALLBACK[key] ?? "#bdb6a8",
    roughness: 0.85,
    metalness: 0,
  });
  cache.set(key, m);
  void loadManifest().then((man) => {
    const entry = man?.textures[key];
    if (!entry) return;
    const { files, size_m } = entry;
    const adjust = ADJUST[key] ?? {};
    if (files.map) {
      m.map = tex(files.map, size_m, true, adjust.grey);
      m.color.set(adjust.tint ?? "#ffffff");
    }
    if (files.normal) m.normalMap = tex(files.normal, size_m, false);
    if (files.arm) {
      // Poly Haven "ARM": ambient occlusion (R), roughness (G), metalness (B).
      const arm = tex(files.arm, size_m, false);
      m.aoMap = arm;
      m.roughnessMap = arm;
      m.metalnessMap = arm;
      m.roughness = 1;
      m.metalness = 1;
    }
    m.needsUpdate = true;
  });
  return m;
}

/** A plain coloured material (procedural furniture, trims), cached by colour + finish. */
export function paint(color: string, roughness = 0.6, metalness = 0): THREE.MeshStandardMaterial {
  const key = `paint:${color}:${roughness}:${metalness}`;
  const hit = cache.get(key);
  if (hit) return hit as THREE.MeshStandardMaterial;
  const m = new THREE.MeshStandardMaterial({ color, roughness, metalness });
  cache.set(key, m);
  return m;
}
