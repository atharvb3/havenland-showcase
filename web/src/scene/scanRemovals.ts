import * as THREE from "three";
import { fromHalf, type SplatMesh } from "@sparkjsdev/spark";

/**
 * Boxes taken out of a splat scan. The splats inside each box are hidden (their opacity set
 * to zero in the loaded data, the original kept to put back), never repainted: nothing is made
 * up to fill the gap. Where the box sat
 * on the ground, the scan never saw the ground under the removed thing, so a plain flat floor
 * is drawn there, in a neutral grey, rather than guessed ground.
 */

export interface ScanRemoval {
  id: string;
  name?: string | null;
  /** Centre, in the scene's (scan's) units. */
  x: number;
  y: number;
  z: number;
  /** Full sizes along the box's own x (width), y (height), z (depth). */
  w: number;
  h: number;
  d: number;
  /** Turn about y, radians. */
  rot: number;
  /** Draw a plain floor where the scan never saw the ground. */
  floor: boolean;
}

const UNSEEN = new THREE.MeshStandardMaterial({
  color: "#7f7b70",
  roughness: 1,
  polygonOffset: true,
  polygonOffsetFactor: -1,
  polygonOffsetUnits: -2,
});
const BOX_EDGES = new THREE.BoxGeometry(1, 1, 1);
const EDGES = new THREE.EdgesGeometry(BOX_EDGES);

export interface ScanRemovalLayer {
  readonly group: THREE.Group;
  setSelected(id: string | null): void;
  dispose(): void;
}

/**
 * The boxes' wireframes and the "not seen" floors at the ground's height (hideInBoxes does the
 * hiding).
 */
export function buildScanRemovals(boxes: ScanRemoval[], groundY: number): ScanRemovalLayer {
  const group = new THREE.Group();
  group.name = "scan-removals";
  const lines = new Map<string, THREE.LineSegments>();
  const materials: THREE.Material[] = [];
  const geometries: THREE.BufferGeometry[] = [];
  for (const b of boxes) {
    const mat = new THREE.LineBasicMaterial({
      color: "#e8efe9",
      transparent: true,
      depthTest: false,
    });
    materials.push(mat);
    const wire = new THREE.LineSegments(EDGES, mat);
    wire.position.set(b.x, b.y, b.z);
    wire.rotation.set(0, b.rot, 0);
    wire.scale.set(b.w, b.h, b.d);
    wire.renderOrder = 6;
    group.add(wire);
    lines.set(b.id, wire);

    const bottom = b.y - b.h / 2;
    // Only for a box that reaches the ground: one floating in the air hid nothing on it.
    if (b.floor && bottom <= groundY + 0.05 * b.h) {
      const plane = new THREE.PlaneGeometry(b.w, b.d).rotateX(-Math.PI / 2);
      geometries.push(plane);
      const floor = new THREE.Mesh(plane, UNSEEN);
      floor.position.set(b.x, groundY + 0.005 * Math.max(b.w, b.d), b.z);
      floor.rotation.set(0, b.rot, 0);
      floor.receiveShadow = true;
      floor.name = `unseen-${b.id}`;
      group.add(floor);
    }
  }
  return {
    group,
    setSelected(id) {
      for (const [key, line] of lines) {
        (line.material as THREE.LineBasicMaterial).color.set(key === id ? "#f2c14e" : "#e8efe9");
      }
    },
    dispose() {
      for (const m of materials) m.dispose();
      for (const g of geometries) g.dispose();
    },
  };
}

/** Every half-float bit pattern as a number, so decoding 4 million centres is a lookup. */
let halves: Float32Array | null = null;
function halfTable(): Float32Array {
  if (!halves) {
    halves = new Float32Array(65536);
    for (let i = 0; i < 65536; i++) halves[i] = fromHalf(i);
  }
  return halves;
}

/**
 * Hide the splats whose centres are inside any of the boxes (scene coordinates), and show
 * again those that no longer are. Works on the loaded data once per change, not per frame.
 * Returns how many splats are hidden, or null when the scan's data can't be edited this way.
 */
export function hideInBoxes(mesh: SplatMesh, boxes: ScanRemoval[]): number | null {
  const ps = mesh.packedSplats;
  const arr = ps?.packedArray;
  if (!ps || !arr) return null;
  const n = ps.numSplats;
  // The scan's own opacities, kept the first time so a box can be put back.
  let alpha = mesh.userData.originalAlpha as Uint8Array | undefined;
  if (!alpha || alpha.length !== n) {
    alpha = new Uint8Array(n);
    for (let i = 0; i < n; i++) alpha[i] = arr[i * 4] >>> 24;
    mesh.userData.originalAlpha = alpha;
  }
  mesh.updateMatrixWorld();
  // For each box: from the splat's own frame straight into the box's (centred, unturned).
  const toBox = boxes.map((b) => {
    const box = new THREE.Matrix4().compose(
      new THREE.Vector3(b.x, b.y, b.z),
      new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), b.rot),
      new THREE.Vector3(1, 1, 1),
    );
    return {
      m: box.invert().multiply(mesh.matrixWorld).elements,
      hw: b.w / 2,
      hh: b.h / 2,
      hd: b.d / 2,
    };
  });
  const half = halfTable();
  let hidden = 0;
  for (let i = 0; i < n; i++) {
    const i4 = i * 4;
    let a = alpha[i];
    if (toBox.length && a > 0) {
      const w1 = arr[i4 + 1];
      const x = half[w1 & 0xffff];
      const y = half[w1 >>> 16];
      const z = half[arr[i4 + 2] & 0xffff];
      for (const { m, hw, hh, hd } of toBox) {
        const u = m[0] * x + m[4] * y + m[8] * z + m[12];
        if (u < -hw || u > hw) continue;
        const v = m[1] * x + m[5] * y + m[9] * z + m[13];
        if (v < -hh || v > hh) continue;
        const t = m[2] * x + m[6] * y + m[10] * z + m[14];
        if (t < -hd || t > hd) continue;
        a = 0;
        hidden++;
        break;
      }
    }
    arr[i4] = ((arr[i4] & 0x00ffffff) | (a << 24)) >>> 0;
  }
  ps.needsUpdate = true;
  // (As Spark's own generators do after changing a mesh's splats: redraw it from the data.)
  (mesh as unknown as { updateVersion?: () => void }).updateVersion?.();
  return hidden;
}
