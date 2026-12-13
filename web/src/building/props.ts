import * as THREE from "three";
import { BARN, CISTERN, DRIVEWAY, GARDEN, TANK_HEIGHT_M, TANK_RADIUS_M } from "./sizes";
import { metricUV } from "./mesh";
import { material, paint } from "./materials";
import { standaloneTree } from "../scene/trees";
import { SEPTIC } from "./septic";

/**
 * Realistic site props at true size (metres): a galvanised water tank, a row of solar modules on
 * a ground-mount rack, and a tree. Same conventions as buildings: base at y = 0, front +z.
 */
export function buildProp(type: string, seed = 1): THREE.Object3D | null {
  let g: THREE.Group;
  if (type === "tank") g = waterTank();
  else if (type === "solar_row") g = solarRow();
  else if (type === "tree") g = standaloneTree(seed);
  else if (type === "well") g = wellhead();
  else if (type === "septic") g = septicSystem();
  else if (type === "barn") g = poleBarn();
  else if (type === "garden") g = gardenBeds(seed);
  else if (type === "cistern") g = cistern();
  else if (type === "driveway") g = driveway();
  else return null;
  g.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) {
      o.castShadow = true;
      o.receiveShadow = true;
    }
  });
  return g;
}

function mesh(geo: THREE.BufferGeometry, mat: THREE.Material, uv = true) {
  if (uv) metricUV(geo);
  return new THREE.Mesh(geo, mat);
}

/** ~17,700 L corrugated steel tank: 3 m across, 2.5 m tall, on a concrete pad. */
function waterTank(): THREE.Group {
  const g = new THREE.Group();
  const r = TANK_RADIUS_M;
  const h = TANK_HEIGHT_M;
  const pad = mesh(new THREE.CylinderGeometry(r + 0.3, r + 0.3, 0.15, 48).translate(0, 0.075, 0), material("concrete"));
  // Corrugated sides: cylinder UVs wrap the circumference in metres so the ribs run vertically.
  const sideGeo = new THREE.CylinderGeometry(r, r, h, 64, 1, true).translate(0, 0.15 + h / 2, 0);
  const uv = sideGeo.attributes.uv as THREE.BufferAttribute;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 2 * Math.PI * r, uv.getY(i) * h);
  const side = new THREE.Mesh(sideGeo, material("corrugated_metal"));
  const roof = new THREE.Mesh(
    new THREE.ConeGeometry(r + 0.05, 0.45, 64).translate(0, 0.15 + h + 0.225, 0),
    paint("#a9b0b3", 0.4, 0.8),
  );
  const rim = new THREE.Mesh(new THREE.TorusGeometry(r, 0.03, 8, 64).rotateX(Math.PI / 2).translate(0, 0.15 + h, 0), material("steel"));
  const hatch = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.25, 0.08, 24).translate(0.6, 0.15 + h + 0.2, 0), material("steel"));
  // Outlet with a valve and a short pipe run.
  const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.8, 16).rotateX(Math.PI / 2).translate(0, 0.35, r + 0.35), paint("#2d2f31", 0.5));
  const valve = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.14, 0.14).translate(0, 0.35, r + 0.15), paint("#b0362c", 0.5));
  // Ladder up the side.
  const ladder = new THREE.Group();
  for (const x of [-0.2, 0.2]) ladder.add(new THREE.Mesh(new THREE.BoxGeometry(0.04, h + 0.4, 0.04).translate(x, 0.15 + (h + 0.4) / 2, 0), material("steel")));
  for (let y = 0.4; y < h + 0.4; y += 0.3) ladder.add(new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.4, 8).rotateZ(Math.PI / 2).translate(0, y, 0), material("steel")));
  ladder.position.set(0, 0, -(r + 0.08));
  g.add(pad, side, roof, rim, hatch, pipe, valve, ladder);
  return g;
} // prettier-ignore

let cellTexture: THREE.CanvasTexture | null = null;

/** Monocrystalline cells: dark blue-black squares with thin silver busbars, one module per texture. */
function solarCells(): THREE.CanvasTexture {
  if (cellTexture) return cellTexture;
  const W = 240;
  const H = 480;
  const c = document.createElement("canvas");
  c.width = W;
  c.height = H;
  const ctx = c.getContext("2d")!;
  ctx.fillStyle = "#c9cdd0";
  ctx.fillRect(0, 0, W, H);
  const cols = 6;
  const rows = 12;
  const cw = W / cols;
  const ch = H / rows;
  for (let i = 0; i < cols; i++) {
    for (let j = 0; j < rows; j++) {
      const shade = 18 + ((i * 7 + j * 13) % 6);
      ctx.fillStyle = `rgb(${shade}, ${shade + 6}, ${shade + 22})`;
      ctx.fillRect(i * cw + 1.5, j * ch + 1.5, cw - 3, ch - 3);
      ctx.fillStyle = "rgba(190,195,200,0.55)";
      for (const b of [0.33, 0.66]) ctx.fillRect(i * cw + cw * b, j * ch + 2, 1, ch - 4);
    }
  }
  cellTexture = new THREE.CanvasTexture(c);
  cellTexture.colorSpace = THREE.SRGBColorSpace;
  cellTexture.anisotropy = 8;
  return cellTexture;
}

/** Ten 1.13 x 2.28 m modules (~4 kW) in portrait on a 25° ground-mount rack, facing +z. */
function solarRow(): THREE.Group {
  const g = new THREE.Group();
  const n = 10;
  const mw = 1.134;
  const ml = 2.278;
  const gap = 0.02;
  const tilt = THREE.MathUtils.degToRad(25);
  const low = 0.6;
  const rise = Math.sin(tilt) * ml;
  const run = Math.cos(tilt) * ml;
  const length = n * (mw + gap);
  const glass = new THREE.MeshPhysicalMaterial({
    map: solarCells(),
    roughness: 0.08,
    metalness: 0.1,
    clearcoat: 1,
    clearcoatRoughness: 0.05,
    envMapIntensity: 1.2,
  });
  const frame = material("aluminium");
  const panels = new THREE.Group();
  for (let i = 0; i < n; i++) {
    const x = -length / 2 + mw / 2 + i * (mw + gap);
    const p = new THREE.Mesh(new THREE.BoxGeometry(mw, 0.035, ml), [
      frame,
      frame,
      glass,
      frame,
      frame,
      frame,
    ]);
    p.position.x = x;
    panels.add(p);
  }
  // Tilt the module plane so its +z edge is low (it faces +z, toward the equator once placed).
  panels.rotation.x = tilt;
  panels.position.set(0, low + rise / 2 + 0.05, 0);
  g.add(panels);
  // Rack: purlins under the modules, posts every ~2.3 m, front low, back high.
  const steel = paint("#9aa2a6", 0.45, 0.85);
  for (const s of [-0.3, 0.3]) {
    const purlin = new THREE.Mesh(new THREE.BoxGeometry(length + 0.1, 0.06, 0.06), steel);
    purlin.position.set(0, low + rise / 2 - s * Math.sin(tilt) * ml * 0.9, s * run * 0.9);
    g.add(purlin);
  }
  for (let x = -length / 2 + 0.2; x <= length / 2 - 0.1; x += 2.3) {
    const front = run * 0.45;
    const back = -run * 0.45;
    const hFront = low + rise / 2 - Math.sin(tilt) * ml * 0.45;
    const hBack = low + rise / 2 + Math.sin(tilt) * ml * 0.45;
    g.add(
      new THREE.Mesh(
        new THREE.BoxGeometry(0.08, hFront, 0.08).translate(x, hFront / 2, front),
        steel,
      ),
    );
    g.add(
      new THREE.Mesh(new THREE.BoxGeometry(0.08, hBack, 0.08).translate(x, hBack / 2, back), steel),
    );
    for (const z of [front, back]) {
      g.add(
        new THREE.Mesh(
          new THREE.CylinderGeometry(0.15, 0.15, 0.12, 16).translate(x, 0.06, z),
          material("concrete"),
        ),
      );
    }
  }
  return g;
}

/** A drilled well: steel casing with a sanitary cap on a small concrete pad, and a pressure tank. */
function wellhead(): THREE.Group {
  const g = new THREE.Group();
  g.add(mesh(new THREE.BoxGeometry(1.2, 0.12, 1.2).translate(0, 0.06, 0), material("concrete")));
  g.add(new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.085, 0.55, 20).translate(0, 0.39, 0), material("steel")));
  g.add(new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.08, 20).translate(0, 0.7, 0), paint("#2f3a3f", 0.5, 0.4)));
  g.add(new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.3, 10).rotateZ(Math.PI / 2).translate(0.2, 0.55, 0), paint("#2d2f31", 0.5)));
  // A bright marker post, as wells are often flagged so mowers and trucks miss them.
  g.add(new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 1.4, 8).translate(-0.45, 0.7, -0.45), paint("#d9532c", 0.5)));
  return g;
} // prettier-ignore

/**
 * A septic tank's two access lids at the surface, and a trench drain field behind it: grassy
 * mounded strips over the gravel trenches, with inspection ports at their ends.
 */
function septicSystem(): THREE.Group {
  const g = new THREE.Group();
  const { tank, field } = SEPTIC;
  g.add(mesh(new THREE.BoxGeometry(tank.width, 0.08, tank.depth).translate(0, 0.04, 0), material("concrete")));
  for (const x of [-0.6, 0.6]) {
    g.add(new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.3, 0.1, 24).translate(x, 0.12, 0), paint("#3b6b3f", 0.7)));
  }
  // Header pipe from the tank to the field's distribution box.
  const run = -field.centerZ - field.halfD - tank.depth / 2;
  g.add(new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.06, 0.5).translate(0, 0.03, -tank.depth / 2 - run), material("concrete")));
  const grass = paint("#6f8a45", 0.95);
  const ports = paint("#e8e2d0", 0.6);
  const spacing = (2 * field.halfW) / field.trenches;
  for (let i = 0; i < field.trenches; i++) {
    const x = -field.halfW + spacing * (i + 0.5);
    // A grassy strip over each trench, laid on the ground (userData.drape) so it doesn't float
    // or sink on a slope; its inspection ports stand on the ground at each end.
    const geo = new THREE.PlaneGeometry(field.trenchWidth, 2 * field.halfD, 1, 18).rotateX(-Math.PI / 2).translate(x, 0.1, field.centerZ);
    const strip = mesh(geo, grass);
    Object.assign(strip.userData, { drape: true, base: (geo.attributes.position.array as Float32Array).slice() });
    g.add(strip);
    for (const end of [-1, 1]) {
      const port = new THREE.Group();
      port.position.set(x, 0, field.centerZ + end * (field.halfD - 0.3));
      Object.assign(port.userData, { settle: true, halfW: 0.06, halfD: 0.06 });
      port.add(new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.35, 12).translate(0, 0.17, 0), ports));
      g.add(port);
    }
  }
  return g;
} // prettier-ignore

/**
 * A 40 × 30 ft pole barn (BARN): corrugated steel walls on a slab, a 4:12 steel gable roof
 * with the ridge front to back, and a pair of 6 × 12 ft sliding doors in the front gable end.
 */
function poleBarn(): THREE.Group {
  const g = new THREE.Group();
  const { width: W, depth: D, eave: H, pitch, overhang: o } = BARN;
  const t = 0.15;
  const steel = material("corrugated_metal");
  const trim = paint("#e9e6dd", 0.6);
  const box = (w: number, h: number, d: number, x: number, y: number, z: number, m: THREE.Material) =>
    mesh(new THREE.BoxGeometry(w, h, d).translate(x, y, z), m);
  g.add(box(W + 0.3, 0.15, D + 0.3, 0, 0.075, 0, material("concrete")));
  g.add(box(t, H, D, -W / 2 + t / 2, H / 2, 0, steel), box(t, H, D, W / 2 - t / 2, H / 2, 0, steel));
  g.add(box(W, H, t, 0, H / 2, -D / 2 + t / 2, steel));
  // Front: walls either side of a 12 × 12 ft doorway, and the header over it.
  const door = 12 * 0.3048;
  const side = (W - door) / 2;
  for (const s of [-1, 1]) g.add(box(side, H, t, s * (door / 2 + side / 2), H / 2, D / 2 - t / 2, steel));
  g.add(box(door, H - door, t, 0, door + (H - door) / 2, D / 2 - t / 2, steel));
  // The two leaves, shut, on a track above the doorway, with white X bracing.
  const red = paint("#8b2f27", 0.7);
  for (const s of [-1, 1]) {
    const cx = (s * door) / 4;
    g.add(box(door / 2 - 0.02, door, 0.06, cx, door / 2, D / 2 + 0.05, red));
    const diag = Math.hypot(door / 2, door);
    for (const a of [1, -1]) {
      const brace = box(0.12, diag - 0.15, 0.03, 0, 0, 0, trim); // inside the leaf when turned
      brace.position.set(cx, door / 2, D / 2 + 0.095); // turned about its own centre
      brace.rotation.z = a * Math.atan2(door / 2, door);
      g.add(brace);
    }
  }
  g.add(box(door * 1.6, 0.12, 0.12, 0, door + 0.12, D / 2 + 0.06, material("steel")));
  // Gable ends front and back, then the roof: two slopes from the eaves to the ridge.
  const rise = (W / 2) * pitch;
  const tri = new THREE.Shape([new THREE.Vector2(-W / 2, 0), new THREE.Vector2(W / 2, 0), new THREE.Vector2(0, rise)]);
  for (const z of [-D / 2 + t / 2, D / 2 - t / 2]) {
    const gable = mesh(new THREE.ExtrudeGeometry(tri, { depth: t, bevelEnabled: false }).translate(0, H, z - t / 2), steel);
    g.add(gable);
  }
  const roofMat = material("standing_seam");
  const run = W / 2 + o;
  const slope = Math.hypot(run, run * pitch);
  const ang = Math.atan(pitch);
  for (const s of [-1, 1]) {
    const panel = mesh(new THREE.BoxGeometry(slope, 0.06, D + 2 * o), roofMat);
    // The slope runs from the ridge (H + rise) down to the eave, o past the wall.
    panel.position.set((s * run) / 2, H + rise - (run * pitch) / 2 + 0.03, 0);
    panel.rotation.z = -s * ang;
    g.add(panel);
  }
  g.add(box(0.2, 0.08, D + 2 * o, 0, H + rise + 0.06, 0, roofMat)); // ridge cap
  return g;
} // prettier-ignore

/**
 * Six raised cedar beds (GARDEN) in two rows on a mulched plot, planted. The plot drapes on the
 * ground and each bed settles level on it (userData.settle), as the layer lays them out.
 */
function gardenBeds(seed: number): THREE.Group {
  const g = new THREE.Group();
  const { beds, bedWidth: bw, bedLength: bl, path, rows } = GARDEN;
  const perRow = beds / rows;
  const plotW = perRow * bw + (perRow + 1) * path;
  const plotD = rows * bl + (rows + 1) * path;
  const plotGeo = new THREE.PlaneGeometry(plotW, plotD, 6, 12).rotateX(-Math.PI / 2).translate(0, 0.03, 0);
  const plot = mesh(plotGeo, material("gravel"));
  plot.userData.drape = true;
  plot.userData.base = (plotGeo.attributes.position.array as Float32Array).slice();
  g.add(plot);
  const wood = material("cedar_siding");
  const soil = paint("#3e2c1f", 0.95);
  const greens = ["#3d5f2a", "#4a6e30", "#35552a", "#567a36", "#2f4d24"].map((c) => paint(c, 0.9));
  let r = (seed >>> 0) % 9973 || 1;
  const rand = () => ((r = (r * 16807) % 2147483647) / 2147483647);
  const h = 0.3;
  for (let row = 0; row < rows; row++) {
    const z = -plotD / 2 + path + bl / 2 + row * (bl + path);
    for (let i = 0; i < perRow; i++) {
      const bed = new THREE.Group();
      bed.position.set(-plotW / 2 + path + bw / 2 + i * (bw + path), 0, z);
      Object.assign(bed.userData, { settle: true, halfW: bw / 2, halfD: bl / 2 });
      for (const sx of [-1, 1]) bed.add(mesh(new THREE.BoxGeometry(0.05, h, bl).translate(sx * (bw / 2 - 0.025), h / 2, 0), wood));
      for (const sz of [-1, 1]) bed.add(mesh(new THREE.BoxGeometry(bw, h, 0.05).translate(0, h / 2, sz * (bl / 2 - 0.025)), wood));
      bed.add(new THREE.Mesh(new THREE.BoxGeometry(bw - 0.1, 0.02, bl - 0.1).translate(0, h - 0.04, 0), soil));
      // Three rows of low, leafy plants down the bed.
      for (let k = 0; k < 14; k++) {
        for (const px of [-0.35, 0, 0.35]) {
          if (rand() < 0.15) continue; // a gap here and there
          const size = 0.07 + rand() * 0.1;
          const plant = new THREE.Mesh(new THREE.IcosahedronGeometry(size, 1), greens[Math.floor(rand() * greens.length)]);
          plant.scale.y = 0.65;
          plant.position.set(px + (rand() - 0.5) * 0.08, h - 0.03 + size * 0.4, -bl / 2 + 0.25 + (k * (bl - 0.5)) / 13);
          bed.add(plant);
        }
      }
      g.add(bed);
    }
  }
  return g;
} // prettier-ignore

/** A buried 10,000 gal precast cistern (CISTERN): its lid at grade, two risers and a vent. */
function cistern(): THREE.Group {
  const g = new THREE.Group();
  const { width: w, length: l } = CISTERN;
  g.add(mesh(new THREE.BoxGeometry(w, 0.1, l).translate(0, 0.05, 0), material("concrete")));
  const lid = paint("#3b6b3f", 0.7);
  for (const z of [-l / 4, l / 4]) {
    g.add(new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 0.3, 24).translate(0, 0.25, z), material("concrete")));
    g.add(new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.34, 0.05, 24).translate(0, 0.42, z), lid));
  }
  g.add(new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.9, 12).translate(w / 2 - 0.3, 0.5, 0), paint("#e8e2d0", 0.6)));
  const cap = new THREE.Mesh(new THREE.TorusGeometry(0.1, 0.03, 8, 16, Math.PI), paint("#e8e2d0", 0.6));
  cap.position.set(w / 2 - 0.2, 0.95, 0);
  g.add(cap);
  return g;
} // prettier-ignore

/**
 * A 20 m segment of 12 ft gravel driveway (DRIVEWAY), along the block's z. Its strip is
 * subdivided so the layer can lay it on the terrain (userData.drape: the vertices follow
 * the ground instead of the block sitting flat at its centre's height).
 */
function driveway(): THREE.Group {
  const g = new THREE.Group();
  const geo = new THREE.PlaneGeometry(DRIVEWAY.width, DRIVEWAY.length, 2, 40).rotateX(-Math.PI / 2);
  geo.translate(0, 0.05, 0);
  const strip = mesh(geo, material("gravel"));
  strip.name = "driveway";
  strip.userData.drape = true;
  strip.userData.base = (geo.attributes.position.array as Float32Array).slice();
  g.add(strip);
  return g;
}
