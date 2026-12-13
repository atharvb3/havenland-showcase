// Runs in: Node 20+ (PowerShell or WSL2). `npm run make:blocks`
// Builds the low-poly block GLBs in public/assets/blocks/ from three.js primitives.
// Hand-made Blender GLBs with the same file names can replace these at any time.
import { writeFile, mkdir } from "node:fs/promises";
import * as THREE from "three";
import { GLTFExporter } from "three/examples/jsm/exporters/GLTFExporter.js";

// GLTFExporter reads its output Blob through FileReader, which Node lacks.
globalThis.FileReader ??= class {
  readAsArrayBuffer(blob) {
    blob.arrayBuffer().then((buf) => {
      this.result = buf;
      this.onloadend?.();
    });
  }
};

const OUT = new URL("../public/assets/blocks/", import.meta.url);

const mat = (color, extra = {}) =>
  new THREE.MeshStandardMaterial({ color, roughness: 0.85, metalness: 0, ...extra });

const WOOD = mat("#b9895a");
const WOOD_DARK = mat("#7a5638");
const ROOF = mat("#4a4f4a");
const METAL = mat("#9aa3a6", { roughness: 0.5, metalness: 0.4 });
const PANEL = mat("#1d2f4a", { roughness: 0.3, metalness: 0.2 });
const GLASS = mat("#cfe8df", { transparent: true, opacity: 0.45, roughness: 0.1 });
const TANK = mat("#5f7f8c", { roughness: 0.6 });
const LEAF = mat("#3f7a3a");
const TRUNK = mat("#6b4a2f");
const DOOR = mat("#3b2b1f");

function mesh(geometry, material, [x, y, z] = [0, 0, 0], [rx, ry, rz] = [0, 0, 0]) {
  const m = new THREE.Mesh(geometry, material);
  m.position.set(x, y, z);
  m.rotation.set(rx, ry, rz);
  return m;
}

/** A gable roof prism spanning `w` (x) by `d` (z), eaves at `eave`, ridge at `ridge`. */
function gableRoof(w, d, eave, ridge, overhang, material) {
  const shape = new THREE.Shape();
  const hw = w / 2 + overhang;
  shape.moveTo(-hw, 0);
  shape.lineTo(hw, 0);
  shape.lineTo(0, ridge - eave);
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, { depth: d + overhang * 2, bevelEnabled: false });
  geo.translate(0, eave, -(d / 2 + overhang));
  return new THREE.Mesh(geo, material);
}

/** A house-like box with a gable roof: footprint w × d metres, front faces +z. */
function gabled(w, d, wallH, ridgeH, walls, roof) {
  const g = new THREE.Group();
  g.add(mesh(new THREE.BoxGeometry(w, wallH, d), walls, [0, wallH / 2, 0]));
  // The triangular gable fill and the roof share one orientation: ridge along x.
  const fill = gableRoof(d, w, wallH, ridgeH, 0, walls);
  fill.rotation.y = Math.PI / 2;
  g.add(fill);
  const r = gableRoof(d, w, wallH + 0.02, ridgeH + 0.08, 0.35, roof);
  r.rotation.y = Math.PI / 2;
  g.add(r);
  return g;
}

// Every block sits on y = 0 with its footprint centred on the origin. Units are metres.
const BLOCKS = {
  "test-cube": () => {
    const g = new THREE.Group();
    g.add(mesh(new THREE.BoxGeometry(1, 1, 1), mat("#c8743a"), [0, 0.5, 0]));
    return g;
  },

  // 6 × 4 m cabin, about 24 m².
  cabin: () => {
    const g = gabled(6, 4, 2.6, 4.2, WOOD, ROOF);
    g.add(mesh(new THREE.BoxGeometry(0.9, 2.0, 0.08), DOOR, [0, 1.0, 2.02]));
    g.add(mesh(new THREE.BoxGeometry(1.2, 0.9, 0.06), GLASS, [-1.8, 1.5, 2.02]));
    g.add(mesh(new THREE.BoxGeometry(1.2, 0.9, 0.06), GLASS, [1.8, 1.5, 2.02]));
    // Small deck.
    g.add(mesh(new THREE.BoxGeometry(3, 0.2, 1.5), WOOD_DARK, [0, 0.1, 2.75]));
    return g;
  },

  // 8 × 4 m hoop greenhouse.
  greenhouse: () => {
    const g = new THREE.Group();
    const hoop = new THREE.CylinderGeometry(2, 2, 8, 16, 1, true, -Math.PI / 2, Math.PI);
    g.add(mesh(hoop, GLASS, [0, 0.4, 0], [0, 0, Math.PI / 2]));
    for (let i = 0; i <= 4; i++) {
      const rib = new THREE.TorusGeometry(2, 0.04, 6, 16, Math.PI);
      g.add(mesh(rib, METAL, [-4 + i * 2, 0.4, 0], [0, Math.PI / 2, 0]));
    }
    g.add(mesh(new THREE.BoxGeometry(8, 0.4, 4), WOOD_DARK, [0, 0.2, 0]));
    // End walls.
    const end = new THREE.CircleGeometry(2, 16, 0, Math.PI);
    g.add(mesh(end, GLASS, [4, 0.4, 0], [0, Math.PI / 2, 0]));
    g.add(mesh(end, GLASS, [-4, 0.4, 0], [0, -Math.PI / 2, 0]));
    return g;
  },

  // One rack of 10 panels (~4 kW), 11 m long, tilted 25° toward +z (the equator, once placed).
  solar_row: () => {
    const g = new THREE.Group();
    const tilt = THREE.MathUtils.degToRad(25);
    const depth = 2.0;
    const rise = Math.sin(tilt) * depth;
    for (let i = 0; i < 10; i++) {
      const x = -4.95 + i * 1.1;
      g.add(
        mesh(
          new THREE.BoxGeometry(1.05, 0.04, depth),
          PANEL,
          [x, 0.8 + rise / 2, 0],
          [-tilt, 0, 0],
        ),
      );
    }
    for (const x of [-5, -1.7, 1.7, 5]) {
      g.add(mesh(new THREE.BoxGeometry(0.08, 0.8, 0.08), METAL, [x, 0.4, 0.8]));
      g.add(
        mesh(new THREE.BoxGeometry(0.08, 0.8 + rise, 0.08), METAL, [x, (0.8 + rise) / 2, -0.8]),
      );
    }
    return g;
  },

  // ~17,000 L water tank: 3 m diameter, 2.5 m tall.
  tank: () => {
    const g = new THREE.Group();
    g.add(mesh(new THREE.CylinderGeometry(1.5, 1.5, 2.5, 24), TANK, [0, 1.35, 0]));
    g.add(mesh(new THREE.ConeGeometry(1.55, 0.4, 24), TANK, [0, 2.8, 0]));
    g.add(mesh(new THREE.CylinderGeometry(1.7, 1.7, 0.1, 24), mat("#8d8a82"), [0, 0.05, 0]));
    return g;
  },

  // 8 × 6 m workshop with a shed (mono-pitch) roof and a roll-up door.
  workshop: () => {
    const g = new THREE.Group();
    g.add(mesh(new THREE.BoxGeometry(8, 3.2, 6), METAL, [0, 1.6, 0]));
    const pitch = Math.atan2(1, 6.6);
    g.add(mesh(new THREE.BoxGeometry(8.6, 0.12, 6.7), ROOF, [0, 3.7, 0], [pitch, 0, 0]));
    g.add(mesh(new THREE.BoxGeometry(3, 2.8, 0.08), mat("#d7d2c4"), [-1.5, 1.4, 3.02]));
    g.add(mesh(new THREE.BoxGeometry(0.9, 2.0, 0.08), DOOR, [2.5, 1.0, 3.02]));
    return g;
  },

  // 12 × 8 m commons hall.
  commons: () => {
    const g = gabled(12, 8, 3.2, 6.0, mat("#c9a77c"), ROOF);
    g.add(mesh(new THREE.BoxGeometry(2.0, 2.4, 0.08), DOOR, [0, 1.2, 4.02]));
    for (const x of [-4, -2, 2, 4]) {
      g.add(mesh(new THREE.BoxGeometry(1.4, 1.4, 0.06), GLASS, [x, 1.7, 4.02]));
    }
    g.add(mesh(new THREE.BoxGeometry(12, 0.25, 2.5), WOOD_DARK, [0, 0.12, 5.25]));
    return g;
  },

  // A 6 m tree.
  tree: () => {
    const g = new THREE.Group();
    g.add(mesh(new THREE.CylinderGeometry(0.15, 0.22, 2.2, 8), TRUNK, [0, 1.1, 0]));
    g.add(mesh(new THREE.IcosahedronGeometry(1.8, 0), LEAF, [0, 3.4, 0]));
    g.add(mesh(new THREE.IcosahedronGeometry(1.3, 0), LEAF, [0.4, 4.7, -0.2]));
    return g;
  },
};

async function exportGlb(object) {
  const exporter = new GLTFExporter();
  return exporter.parseAsync(object, { binary: true });
}

await mkdir(OUT, { recursive: true });
for (const [name, build] of Object.entries(BLOCKS)) {
  const object = build();
  object.name = name;
  const glb = await exportGlb(object);
  await writeFile(new URL(`${name}.glb`, OUT), Buffer.from(glb));
  console.log(`wrote ${name}.glb (${glb.byteLength} bytes)`);
}
