import * as THREE from "three";
import type { ExistingBuilding } from "../api/types";

/**
 * An existing building, drawn only as far as the data goes: its mapped outline always; a plain
 * massing (no doors, windows or roof shape, which nobody mapped) once its storeys are set, with
 * any added storeys in a lighter "new work" colour; bare earth over the footprint when it's to
 * be demolished. The group's origin is the block's position; heights are relative to the
 * highest ground under the footprint (seatExisting moves it there).
 */

const OLD = new THREE.MeshStandardMaterial({ color: "#8f897e", roughness: 0.95 });
const NEW = new THREE.MeshStandardMaterial({ color: "#d9a95e", roughness: 0.85 });
const EDGE = new THREE.LineBasicMaterial({ color: "#2b2a26", transparent: true, opacity: 0.6 });
const EARTH = new THREE.MeshStandardMaterial({ color: "#8a7458", roughness: 1 });
const PICK = new THREE.MeshBasicMaterial({ visible: false });

const lineMaterial = (color: string) =>
  new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.9, depthTest: false });

function shapeOf(footprint: [number, number][]): THREE.Shape {
  // Shapes are drawn in x/y; the footprint is x/z (z south). After rotateX(-π/2) a shape's +y
  // becomes -z, so flip z going in.
  return new THREE.Shape(footprint.map(([x, z]) => new THREE.Vector2(x, -z)));
}

function prism(footprint: [number, number][], y0: number, y1: number, m: THREE.Material) {
  const geo = new THREE.ExtrudeGeometry(shapeOf(footprint), {
    depth: y1 - y0,
    bevelEnabled: false,
  });
  geo.rotateX(-Math.PI / 2); // extrude along +z → along +y
  geo.translate(0, y0, 0);
  const mesh = new THREE.Mesh(geo, m);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  // Its edges, so each storey block reads as a block.
  mesh.add(new THREE.LineSegments(new THREE.EdgesGeometry(geo, 20), EDGE));
  return mesh;
}

/** `rotY`: the block's turn, so a measured ridge (a compass bearing) lands the right way. */
export function buildExisting(info: ExistingBuilding, rotY = 0): THREE.Group {
  const g = new THREE.Group();
  g.name = "existing";
  g.userData.existing = info;
  const ring = info.footprint;
  const pts = [...ring, ring[0]].map(([x, z]) => new THREE.Vector3(x, 0.15, z));
  const outline = new THREE.Line(
    new THREE.BufferGeometry().setFromPoints(pts),
    lineMaterial(info.demolish ? "#ff9a8a" : "#9fd3ff"),
  );
  outline.name = "outline";
  outline.renderOrder = 5;
  g.add(outline);
  // Something to click, the shape of the footprint, invisible.
  const pick = new THREE.Mesh(new THREE.ShapeGeometry(shapeOf(ring)).rotateX(-Math.PI / 2), PICK);
  pick.name = "pick";
  g.add(pick);

  if (info.demolish) {
    const earth = new THREE.Mesh(
      new THREE.ShapeGeometry(shapeOf(ring), 1).rotateX(-Math.PI / 2),
      EARTH,
    );
    earth.name = "cleared";
    earth.receiveShadow = true;
    g.add(earth);
    return g;
  }
  if (info.storeys == null) return g;
  const sh = info.storey_height;
  const old = prism(ring, 0, info.storeys * sh, OLD);
  old.name = "massing";
  g.add(old);
  const plinth = prism(ring, -1, 0, OLD);
  plinth.name = "plinth";
  g.add(plinth);
  if (info.added_storeys > 0) {
    const added = prism(ring, info.storeys * sh, (info.storeys + info.added_storeys) * sh, NEW);
    added.name = "added";
    g.add(added);
  }
  if (info.roof) {
    const roof = roofMesh(
      ring,
      info.roof,
      (info.storeys + info.added_storeys) * sh,
      rotY,
      info.added_storeys > 0,
    );
    if (roof) g.add(roof);
  }
  return g;
}

const ROOF = new THREE.MeshStandardMaterial({
  color: "#5d5953",
  roughness: 0.9,
  side: THREE.DoubleSide,
});

/**
 * The lidar-measured roof on the massing, over the footprint's oriented rectangle (a gable
 * along its measured ridge, a hip, or a shed), rising from the walls' top by the measured
 * ridge less eave. Flat and complex roofs add nothing: the massing's top is the eave.
 * Exported for tests.
 */
export function roofMesh(ring: [number, number][], roof: NonNullable<ExistingBuilding["roof"]>, top: number, rotY = 0, raised = false): THREE.Mesh | null {
  const rise = Math.max(0, roof.ridge_height_m - roof.eave_height_m);
  if (roof.kind === "flat" || roof.kind === "complex" || rise < 0.2) return null;
  // Axes: a gable's ridge as measured (compass, turned into the block's frame), else the outline's.
  let ax: [number, number];
  if (roof.kind === "gable" && roof.ridge_bearing_deg != null) {
    const b = (roof.ridge_bearing_deg * Math.PI) / 180;
    const [we, ws] = [Math.sin(b), -Math.cos(b)];
    const c = Math.cos(rotY);
    const s = Math.sin(rotY);
    ax = [we * c - ws * s, we * s + ws * c];
  } else {
    const cx = ring.reduce((t, p) => t + p[0], 0) / ring.length;
    const cz = ring.reduce((t, p) => t + p[1], 0) / ring.length;
    let sxx = 0, sxz = 0, szz = 0;
    for (const [x, z] of ring) { sxx += (x - cx) ** 2; sxz += (x - cx) * (z - cz); szz += (z - cz) ** 2; }
    const t = 0.5 * Math.atan2(2 * sxz, sxx - szz);
    ax = [Math.cos(t), Math.sin(t)];
  }
  const extent = ([ux, uz]: [number, number]) => {
    const us = ring.map(([x, z]) => x * ux + z * uz);
    const vs = ring.map(([x, z]) => -x * uz + z * ux);
    return [Math.min(...us), Math.max(...us), Math.min(...vs), Math.max(...vs)];
  };
  let [u0, u1, v0, v1] = extent(ax);
  // A hip's ridge runs along the longer side.
  if (roof.kind === "hip" && u1 - u0 < v1 - v0) {
    ax = [-ax[1], ax[0]];
    [u0, u1, v0, v1] = extent(ax);
  }
  const [ux, uz] = ax;
  const [vx, vz] = [-uz, ux];
  const P = (u: number, v: number, y: number) => [u * ux + v * vx, top + y, u * uz + v * vz];
  const vm = (v0 + v1) / 2;
  const tris: number[][] = [];
  const quad = (a: number[], b: number[], c: number[], d: number[]) => tris.push(a, b, c, a, c, d);
  if (roof.kind === "gable") {
    const [a, b, c, d] = [P(u0, v0, 0), P(u1, v0, 0), P(u1, v1, 0), P(u0, v1, 0)];
    const [r0, r1] = [P(u0, vm, rise), P(u1, vm, rise)];
    quad(a, b, r1, r0);
    quad(c, d, r0, r1);
    tris.push(a, r0, d, b, c, r1);
  } else if (roof.kind === "hip") {
    const half = (v1 - v0) / 2;
    const [a, b, c, d] = [P(u0, v0, 0), P(u1, v0, 0), P(u1, v1, 0), P(u0, v1, 0)];
    const [r0, r1] = [P(Math.min(u0 + half, (u0 + u1) / 2), vm, rise), P(Math.max(u1 - half, (u0 + u1) / 2), vm, rise)];
    quad(a, b, r1, r0);
    quad(c, d, r0, r1);
    tris.push(a, r0, d, b, c, r1);
  } else {
    // Shed: low along v0, high along v1, with its end walls.
    const [a, b, c, d] = [P(u0, v0, 0), P(u1, v0, 0), P(u1, v1, rise), P(u0, v1, rise)];
    quad(a, b, c, d);
    tris.push(P(u0, v1, 0), d, a, b, c, P(u1, v1, 0));
    quad(P(u0, v1, 0), P(u1, v1, 0), c, d);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(tris.flat(), 3));
  geo.computeVertexNormals();
  const mesh = new THREE.Mesh(geo, raised ? NEW : ROOF);
  mesh.name = "roof";
  mesh.castShadow = true;
  return mesh;
} // prettier-ignore

/**
 * Stand it on the land: the massing's base at the highest ground under the footprint, its
 * plinth down to the lowest; a demolished footprint's earth laid on the ground point by point.
 */
export function seatExisting(
  obj: THREE.Object3D,
  info: ExistingBuilding,
  x: number,
  z: number,
  rot: number,
  yAt: (x: number, z: number) => number,
) {
  const c = Math.cos(rot);
  const s = Math.sin(rot);
  const world = (lx: number, lz: number): [number, number] => [
    x + lx * c + lz * s,
    z - lx * s + lz * c,
  ];
  let hi = -Infinity;
  let lo = Infinity;
  for (const [lx, lz] of info.footprint) {
    const h = yAt(...world(lx, lz));
    hi = Math.max(hi, h);
    lo = Math.min(lo, h);
  }
  if (!Number.isFinite(hi)) hi = lo = yAt(x, z);
  obj.position.set(x, hi, z);
  obj.rotation.set(0, rot, 0);
  const plinth = obj.getObjectByName("plinth");
  if (plinth) plinth.scale.y = hi - lo + 0.15;
  const earth = obj.getObjectByName("cleared") as THREE.Mesh | undefined;
  const outline = obj.getObjectByName("outline") as THREE.Line | undefined;
  for (const part of [earth, outline]) {
    const pos = part?.geometry.getAttribute("position") as THREE.BufferAttribute | undefined;
    if (!pos) continue;
    for (let i = 0; i < pos.count; i++) {
      pos.setY(i, yAt(...world(pos.getX(i), pos.getZ(i))) - hi + (part === earth ? 0.06 : 0.2));
    }
    pos.needsUpdate = true;
  }
}

/** The outline's area, m² (shoelace). */
export function footprintArea(ring: [number, number][]): number {
  let a = 0;
  for (let i = 0; i < ring.length; i++) {
    const [x1, z1] = ring[i];
    const [x2, z2] = ring[(i + 1) % ring.length];
    a += x1 * z2 - x2 * z1;
  }
  return Math.abs(a) / 2;
}
