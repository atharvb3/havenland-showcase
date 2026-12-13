import * as THREE from "three";
import { GLTFExporter } from "three/examples/jsm/exporters/GLTFExporter.js";
import type { Block } from "../api/types";
import { BLOCK_CATALOG } from "./blocks";

/**
 * Names for the exported blocks' top-level nodes, so a CAD or Blender user can tell them
 * apart: a building by its plan's name, anything else by its kind, numbered when there are
 * several ("Water tank 2"); solar rows carry their kW.
 */
export function exportNames(blocks: Block[]): Map<string, string> {
  const base = blocks.map((b) =>
    b.plan?.name
      ? b.plan.name
      : b.type === "solar_row" && b.kw
        ? `${BLOCK_CATALOG[b.type].label} ${b.kw} kW`
        : BLOCK_CATALOG[b.type].label,
  );
  const total = new Map<string, number>();
  for (const n of base) total.set(n, (total.get(n) ?? 0) + 1);
  const seen = new Map<string, number>();
  return new Map(
    blocks.map((b, i) => {
      const n = base[i];
      const k = (seen.get(n) ?? 0) + 1;
      seen.set(n, k);
      return [b.id, total.get(n)! > 1 ? `${n} ${k}` : n];
    }),
  );
}

/** The exported file's root node: says the land isn't in it. */
export const EXPORT_ROOT_NAME = "Havenland layout (terrain-free, metres, y up)";

/**
 * Export the placed blocks (buildings with their rooms and furniture, tanks, solar rows,
 * trees) as one binary glTF, in metres, y up, at their positions in the layout: it opens in
 * Blender, SketchUp (via an importer), or any glTF viewer. The land itself isn't included.
 */
export async function blocksToGlb(
  blocks: THREE.Object3D[],
  name: string,
  unitsPerM = 1,
  names: Map<string, string> = new Map(),
): Promise<Blob> {
  const scene = new THREE.Scene();
  scene.name = name;
  // On a scan the view's units aren't metres (blocks are scaled to match it); undo that.
  const root = new THREE.Group();
  root.name = EXPORT_ROOT_NAME;
  root.scale.setScalar(1 / unitsPerM);
  scene.add(root);
  for (const b of blocks) {
    const copy = b.clone(true);
    const label = names.get(b.userData.blockId as string);
    if (label) copy.name = label;
    // Everything that makes up the model, even parts hidden by the current view (roofs in
    // "See inside"); helpers and lights stay out.
    const lights: THREE.Object3D[] = [];
    copy.traverse((o) => {
      o.visible = true;
      if ((o as THREE.Light).isLight) lights.push(o);
    });
    for (const l of lights) l.removeFromParent();
    root.add(copy);
  }
  // Keep the file a sensible size: textures at most 1024 px, and JPEG wherever no transparency
  // is needed (the exporter writes PNG unless a texture asks otherwise).
  scene.traverse((o) => {
    const mats = (o as THREE.Mesh).material;
    for (const m of Array.isArray(mats) ? mats : mats ? [mats] : []) {
      const std = m as THREE.MeshStandardMaterial;
      const needsAlpha = std.transparent || std.alphaTest > 0;
      for (const key of ["map", "normalMap", "roughnessMap", "metalnessMap", "aoMap"] as const) {
        const tex = std[key];
        if (tex && !(key === "map" && needsAlpha)) tex.userData.mimeType ??= "image/jpeg";
      }
    }
  });
  const buffer = await new GLTFExporter().parseAsync(scene, {
    binary: true,
    onlyVisible: true,
    maxTextureSize: 1024,
  });
  return new Blob([buffer as ArrayBuffer], { type: "model/gltf-binary" });
}

let source: (() => Promise<Blob>) | null = null;

/** The open 3D view registers how to export its layout; the layout panel asks for it. */
export function setLayoutExport(fn: (() => Promise<Blob>) | null) {
  source = fn;
}

export function layoutExport(): (() => Promise<Blob>) | null {
  return source;
}

/** Save a blob as a file through the browser. */
export function download(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
