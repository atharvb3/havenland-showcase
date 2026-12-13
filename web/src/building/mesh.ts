import * as THREE from "three";
import { dormerFaces, type P3 } from "./roof";
import {
  clearRect,
  deriveWalls,
  EXTERIOR_WALL,
  FLOOR_DEPTH,
  hingedAtEnd,
  levelElevation,
  levelPlan,
  overlapArea,
  stairFlight,
  storeys,
  type BuildingPlan,
  type Opening,
  type Room,
  type Wall,
  type WallOpening,
  eaveHeight,
} from "./plan";
import { interiorFinish } from "./interior";
import { material, paint } from "./materials";

/**
 * A building's 3D model, generated from its plan. Local frame: origin at the footprint centre
 * on the finished floor, x = east, y = up, z = south (plan y). Children named "roof" and
 * "ceiling" can be hidden to look inside; "plinth" is stretched to reach uneven ground;
 * "room-lights" are switched on while walking inside.
 */
export function buildBuilding(plan: BuildingPlan): THREE.Group {
  const n = storeys(plan);
  if (n === 1) return new Builder(plan).build();
  // One storey at a time, stacked: the roof on the top one, the plinth and steps under the
  // ground one, a band of wall over each floor structure, and a stair in each stair room that
  // has a stair room above it (whose floor is left open for it).
  const group = new THREE.Group();
  const stairs = (k: number) => levelPlan(plan, k).rooms.filter((r) => r.type === "stair");
  for (let k = 0; k < n; k++) {
    const lv = levelPlan(plan, k);
    const above = k < n - 1 ? stairs(k + 1) : [];
    const below = k > 0 ? stairs(k - 1) : [];
    const level = new Builder(lv, {
      roof: k === n - 1,
      base: k === 0,
      band: k > 0,
      stairsUp: stairs(k).filter((r) => above.some((a) => overlapArea(a, r) > 1)),
      openFloor: stairs(k).filter((r) => below.some((b) => overlapArea(b, r) > 1)),
    }).build();
    level.name = `level-${k}`;
    level.position.y = levelElevation(plan, k);
    level.userData.upper = k > 0;
    group.add(level);
  }
  group.userData.plan = plan;
  return group;
}

interface LevelOptions {
  roof: boolean;
  /** The ground floor: plinth and outside steps. */
  base: boolean;
  /** An upper floor: outside wall across the floor structure under it. */
  band: boolean;
  /** Stair rooms with a stair up from here; stair rooms whose floor is open to the stair. */
  stairsUp: Room[];
  openFloor: Room[];
}

const ONE_STOREY: LevelOptions = {
  roof: true,
  base: true,
  band: false,
  stairsUp: [],
  openFloor: [],
};

/** Floor material for a room: wet rooms get tile, work rooms concrete, the rest the plan's floor. */
export function floorFor(plan: BuildingPlan, room: Room): string {
  if (room.type === "bath" || room.type === "kitchen") return "tile_floor";
  if (["workshop", "storage", "utility", "greenhouse", "garage"].includes(room.type))
    return "concrete_floor";
  return plan.materials.floor;
}

const ROOF_T = 0.12;
const FLOOR_T = 0.04;
const FRAME = 0.06;

type Mat = THREE.Material;

class Builder {
  private readonly W: number;
  private readonly D: number;
  private readonly H: number;
  private readonly glassWalls: boolean;
  private readonly ext: Mat;
  private readonly plaster = material("plaster");
  private readonly trim: Mat;
  private readonly glass = material("glass");
  private readonly frameMat: Mat;
  /** Painted trim inside: door casings and window linings, matching the skirting. */
  private readonly innerTrim = paint("#efece4", 0.45);
  private readonly innerDoor = paint("#e6e2d9", 0.4);
  private readonly outerDoor = paint("#4f3726", 0.5);
  private readonly garageDoor = paint("#e9e7e1", 0.45, 0.1);
  readonly group = new THREE.Group();

  constructor(
    private readonly plan: BuildingPlan,
    private readonly opts: LevelOptions = ONE_STOREY,
  ) {
    this.W = plan.width;
    this.D = plan.depth;
    this.H = plan.wall_height;
    this.glassWalls = plan.materials.exterior === "glass";
    this.ext = material(plan.materials.exterior);
    this.trim = material(plan.materials.trim);
    this.frameMat = this.glassWalls ? material("aluminium") : this.trim;
  }

  build(): THREE.Group {
    const walls = new THREE.Group();
    walls.name = "walls";
    for (const w of deriveWalls(this.plan)) this.wall(w, walls);
    const ceiling = this.ceiling();
    this.group.add(walls, this.floors(), ceiling);
    if (this.opts.roof) this.group.add(this.roof());
    if (this.opts.base) this.group.add(this.plinth(), this.steps());
    if (this.opts.band) this.group.add(this.band());
    if (this.opts.stairsUp.length) this.group.add(this.stairs());
    this.group.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) {
        o.castShadow = true;
        o.receiveShadow = true;
      }
    });
    // Skirting, corner shading, and ceiling lights (added after, so the shading strips and
    // light fittings don't cast shadows). The lights stay off until someone walks inside.
    const { finish, ceilingExtras, lights } = interiorFinish(this.plan);
    ceiling.add(ceilingExtras);
    this.group.add(finish, lights);
    this.group.userData.plan = this.plan;
    return this.group;
  }

  // --- coordinates ---

  private x = (px: number) => px - this.W / 2;
  private z = (py: number) => py - this.D / 2;

  // --- primitives ---

  /** An axis-aligned box from min to max corners, with metre UVs from its final position. */
  private box(
    x0: number,
    x1: number,
    y0: number,
    y1: number,
    z0: number,
    z1: number,
    mat: Mat | Mat[],
    parent: THREE.Object3D,
  ): THREE.Mesh {
    const geo = new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0);
    geo.translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
    metricUV(geo);
    const mesh = new THREE.Mesh(geo, mat);
    parent.add(mesh);
    return mesh;
  }

  // --- walls ---

  private wall(w: Wall, parent: THREE.Object3D) {
    const t = w.thickness;
    // Exterior h walls run past the corners to close them; v walls fit between.
    const ext = w.exterior && w.orient === "h" ? t / 2 : 0;
    const s0 = w.from - ext;
    const s1 = w.to + ext;
    const mats = this.wallMats(w);
    const piece = (a: number, b: number, y0: number, y1: number) => {
      if (b - a < 0.005 || y1 - y0 < 0.005) return;
      if (this.glassWalls && w.exterior) {
        this.glassPanel(w, a, b, y0, y1, parent);
        return;
      }
      if (w.orient === "h") {
        const zc = this.z(w.at);
        this.box(this.x(a), this.x(b), y0, y1, zc - t / 2, zc + t / 2, mats, parent);
      } else {
        const xc = this.x(w.at);
        this.box(xc - t / 2, xc + t / 2, y0, y1, this.z(a), this.z(b), mats, parent);
      }
    };

    let cursor = s0;
    for (const o of w.openings) {
      const a = w.from + o.start;
      const b = w.from + o.end;
      piece(cursor, a, 0, this.H);
      piece(a, b, 0, o.sill);
      piece(a, b, o.head, this.H);
      this.opening(w, o, a, b, parent);
      cursor = b;
    }
    piece(cursor, s1, 0, this.H);
  }

  /** Box face order is +x, -x, +y, -y, +z, -z; the face pointing outside gets the siding. */
  private wallMats(w: Wall): Mat[] {
    const m = Array<Mat>(6).fill(this.plaster);
    if (!w.exterior) return m;
    if (w.orient === "h") m[w.at < 0.01 ? 5 : 4] = this.ext;
    else m[w.at < 0.01 ? 1 : 0] = this.ext;
    m[2] = this.trim; // wall tops (seen under the eaves)
    return m;
  }

  /** Greenhouse walls: a low knee wall, then glass in aluminium frames every ~1 m. */
  private glassPanel(
    w: Wall,
    a: number,
    b: number,
    y0: number,
    y1: number,
    parent: THREE.Object3D,
  ) {
    const knee = Math.min(0.45, y1);
    const t = 0.05;
    const along = (u0: number, u1: number, v0: number, v1: number, mat: Mat, thick: number) => {
      if (w.orient === "h") {
        const zc = this.z(w.at);
        this.box(this.x(u0), this.x(u1), v0, v1, zc - thick / 2, zc + thick / 2, mat, parent);
      } else {
        const xc = this.x(w.at);
        this.box(xc - thick / 2, xc + thick / 2, v0, v1, this.z(u0), this.z(u1), mat, parent);
      }
    };
    if (y0 < knee) along(a, b, y0, knee, material("concrete"), 0.15);
    const g0 = Math.max(y0, knee);
    if (y1 - g0 < 0.02) return;
    along(a, b, g0, y1, this.glass, 0.012);
    const n = Math.max(1, Math.round((b - a) / 1.0));
    for (let i = 0; i <= n; i++) {
      const u = a + ((b - a) * i) / n;
      along(u - t / 2, u + t / 2, g0, y1, this.frameMat, t);
    }
    along(a, b, g0, g0 + t, this.frameMat, t);
    along(a, b, y1 - t, y1, this.frameMat, t);
  }

  // --- doors and windows ---

  private opening(w: Wall, o: WallOpening, a: number, b: number, parent: THREE.Object3D) {
    const g = new THREE.Group();
    g.name = `opening-${o.id}`;
    const t = w.thickness + 0.02;
    const span = b - a;
    const h = o.head - o.sill;
    // Build along +x centred at origin, then turn and place onto the wall.
    const bx = (x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, m: Mat) =>
      this.localBox(x0, x1, y0, y1, z0, z1, m, g);

    const frameMat = this.frameMat;
    // Jambs and head through the wall: the outside half in the building's trim, the inside
    // half painted like the skirting (inside walls are painted through). Greenhouses keep
    // their aluminium both sides.
    const inner = this.glassWalls ? frameMat : this.innerTrim;
    const outer = w.exterior || this.glassWalls ? frameMat : this.innerTrim;
    const frame = (x0: number, x1: number, y0: number, y1: number) => {
      bx(x0, x1, y0, y1, 0, t / 2, outer);
      bx(x0, x1, y0, y1, -t / 2, 0, inner);
    };
    frame(-span / 2, -span / 2 + FRAME, 0, h);
    frame(span / 2 - FRAME, span / 2, 0, h);
    frame(-span / 2, span / 2, h - FRAME, h);
    if (o.type === "window") {
      frame(-span / 2, span / 2, 0, FRAME);
      bx(-span / 2 + FRAME, span / 2 - FRAME, FRAME, h - FRAME, -0.006, 0.006, this.glass);
      if (span > 1.4) bx(-0.03, 0.03, FRAME, h - FRAME, -0.03, 0.03, frameMat); // mullion
      if (w.exterior) {
        // Sill board sticking out on the outside; a painted stool on the inside.
        bx(-span / 2 - 0.05, span / 2 + 0.05, -0.04, 0, -t / 2, t / 2 + 0.06, this.trim);
        if (!this.glassWalls)
          bx(-span / 2 - 0.04, span / 2 + 0.04, -0.03, 0, -t / 2 - 0.05, -t / 2 + 0.01, inner);
      }
    } else if (o.type === "glass_door") {
      const half = (span - 2 * FRAME) / 2;
      for (const sx of [-1, 1]) {
        const c = sx * (half / 2);
        bx(c - half / 2, c + half / 2, 0, h - FRAME, -0.006, 0.006, this.glass);
        bx(c - half / 2, c + half / 2, 0, 0.08, -0.03, 0.03, frameMat);
      }
      bx(-0.03, 0.03, 0, h - FRAME, -0.035, 0.035, frameMat);
    } else if (o.type === "garage_door") {
      // An overhead sectional door, shut: four panels, each with a shallow groove between.
      const inner = span - 2 * FRAME;
      const sections = 4;
      const sh = (h - FRAME) / sections;
      for (let k = 0; k < sections; k++) {
        bx(-inner / 2, inner / 2, k * sh + 0.01, (k + 1) * sh - 0.01, -0.02, 0.02, this.garageDoor);
      }
      bx(-inner / 2, inner / 2, 0, h - FRAME, -0.03, -0.02, this.innerTrim); // the back of the door
    } else if (w.exterior) {
      // A panelled timber front door with a steel handle, shut. The handle is on the jamb away
      // from the hinges. The group is turned onto the wall below; on north and east walls that
      // turn runs its +x against the plan's along-the-side direction.
      const leaf = doorLeaf(span - 2 * FRAME, h - FRAME, this.outerDoor);
      leaf.position.x = -span / 2 + FRAME;
      g.add(leaf);
      const source = this.plan.openings.find((op) => op.id === o.id);
      const against = w.orient === "h" ? w.at < 0.01 : w.at >= 0.01;
      const handleAtEnd = !(source && hingedAtEnd(source)); // in plan terms
      const sign = handleAtEnd !== against ? 1 : -1;
      const hx = sign * (span / 2 - FRAME - 0.09);
      const [h0, h1] = sign > 0 ? [hx - 0.06, hx + 0.02] : [hx - 0.02, hx + 0.06];
      bx(h0, h1, 1.0, 1.03, -0.07, 0.07, material("steel"));
    } else {
      this.openLeaf(w, o, a, b, h, parent);
    }

    // Place: the opening group's +z faces the wall's outward side.
    const mid = (a + b) / 2;
    if (w.orient === "h") {
      g.position.set(this.x(mid), o.sill, this.z(w.at));
      if (w.at < 0.01) g.rotation.y = Math.PI; // north wall faces -z
    } else {
      g.position.set(this.x(w.at), o.sill, this.z(mid));
      g.rotation.y = w.at < 0.01 ? -Math.PI / 2 : Math.PI / 2;
    }
    parent.add(g);
  }

  /**
   * An inside door, standing open: hinged at the opening's west (or north) jamb, or the other
   * one if the plan says so, and swung 80° into the room it belongs to, as the blueprint draws
   * its swing.
   */
  private openLeaf(
    w: Wall,
    o: WallOpening,
    a: number,
    b: number,
    h: number,
    parent: THREE.Object3D,
  ) {
    const source = this.plan.openings.find((op) => op.id === o.id);
    if (!source) return;
    // Which way is into the door's own room: a room's north side has the room to its south.
    const into = source.side === "n" || source.side === "w" ? 1 : -1;
    const len = b - a - 2 * FRAME;
    const leaf = new THREE.Group();
    // Built along +x from the hinge (h walls) or +z (v walls), then swung about the hinge.
    const door = doorLeaf(len, h - FRAME, this.innerDoor);
    const handle = new THREE.Mesh(
      new THREE.BoxGeometry(0.08, 0.03, 0.14).translate(len - 0.1, 1.0, 0),
      material("steel"),
    );
    door.add(handle);
    leaf.add(door);
    const swing = THREE.MathUtils.degToRad(80);
    const off = w.thickness / 2 - 0.03; // the hinge sits at the room-side face of the wall
    // Hinged at the end jamb, the leaf runs back along -x (-z) and swings the other way round.
    const end = hingedAtEnd(source);
    const hingeAt = end ? b - FRAME : a + FRAME;
    const turn = end ? -1 : 1;
    if (w.orient === "h") {
      if (end) door.rotation.y = Math.PI; // along -x
      leaf.position.set(this.x(hingeAt), 0, this.z(w.at) + into * off);
      leaf.rotation.y = -into * swing * turn;
    } else {
      door.rotation.y = end ? Math.PI / 2 : -Math.PI / 2; // along -z or +z
      leaf.position.set(this.x(w.at) + into * off, 0, this.z(hingeAt));
      leaf.rotation.y = into * swing * turn;
    }
    parent.add(leaf);
  }

  private localBox(
    x0: number,
    x1: number,
    y0: number,
    y1: number,
    z0: number,
    z1: number,
    mat: Mat,
    parent: THREE.Object3D,
  ) {
    const geo = new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0);
    geo.translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
    metricUV(geo);
    parent.add(new THREE.Mesh(geo, mat));
  }

  // --- floors, ceiling, plinth, steps ---

  private floors(): THREE.Group {
    const g = new THREE.Group();
    g.name = "floors";
    for (const r of this.plan.rooms) {
      if (this.opts.openFloor.includes(r)) continue; // the stair comes up through it
      const m = material(floorFor(this.plan, r));
      this.box(this.x(r.x), this.x(r.x + r.w), -FLOOR_T, 0, this.z(r.y), this.z(r.y + r.d), m, g);
    }
    return g;
  }

  private ceiling(): THREE.Group {
    const g = new THREE.Group();
    g.name = "ceiling";
    if (this.glassWalls) return g;
    const t = EXTERIOR_WALL;
    this.box(
      -this.W / 2 - t / 2,
      this.W / 2 + t / 2,
      this.H,
      this.H + 0.05,
      -this.D / 2 - t / 2,
      this.D / 2 + t / 2,
      this.plaster,
      g,
    );
    return g;
  }

  /** An upper floor: the outside wall carried across the floor structure below it. */
  private band(): THREE.Group {
    const g = new THREE.Group();
    g.name = "band";
    const t = EXTERIOR_WALL;
    const [x0, x1, z0, z1] = [-this.W / 2, this.W / 2, -this.D / 2, this.D / 2];
    const y0 = -FLOOR_DEPTH;
    const y1 = 0;
    const m = this.glassWalls ? this.frameMat : this.ext;
    this.box(x0 - t / 2, x1 + t / 2, y0, y1, z0 - t / 2, z0 + t / 2, m, g);
    this.box(x0 - t / 2, x1 + t / 2, y0, y1, z1 - t / 2, z1 + t / 2, m, g);
    this.box(x0 - t / 2, x0 + t / 2, y0, y1, z0 + t / 2, z1 - t / 2, m, g);
    this.box(x1 - t / 2, x1 + t / 2, y0, y1, z0 + t / 2, z1 - t / 2, m, g);
    return g;
  }

  /**
   * A straight closed stair in each stair room with a floor above: IRC risers (at most 7¾″)
   * up the room's long side from its north or west end, 10″ treads (shorter if the room is,
   * which the designer is warned about), as wide as the room up to 1.1 m, against its west or
   * north wall.
   */
  private stairs(): THREE.Group {
    const g = new THREE.Group();
    g.name = "stairs";
    const f = stairFlight(this.plan);
    const m = material(this.plan.materials.floor);
    for (const r of this.opts.stairsUp) {
      const c = clearRect(this.plan, r);
      const alongX = c.w >= c.d;
      const long = alongX ? c.w : c.d;
      const wide = Math.min(alongX ? c.d : c.w, 1.1);
      const tread = Math.min(f.tread, long / Math.max(1, f.risers - 1));
      for (let i = 0; i < f.risers - 1; i++) {
        const a = i * tread;
        const top = (i + 1) * f.riser;
        if (alongX) {
          this.box(this.x(c.x + a), this.x(c.x + a + tread), 0, top, this.z(c.y), this.z(c.y + wide), m, g);
        } else {
          this.box(this.x(c.x), this.x(c.x + wide), 0, top, this.z(c.y + a), this.z(c.y + a + tread), m, g);
        }
      }
    }
    return g;
  } // prettier-ignore

  /** Concrete base under the floor; scaled down to the ground by the layout on uneven land. */
  private plinth(): THREE.Mesh {
    const t = EXTERIOR_WALL;
    const geo = new THREE.BoxGeometry(this.W + t + 0.1, 1, this.D + t + 0.1);
    geo.translate(0, -0.5, 0);
    metricUV(geo);
    const mesh = new THREE.Mesh(geo, material("concrete"));
    mesh.name = "plinth";
    mesh.position.y = -FLOOR_T;
    mesh.scale.y = 0.25;
    return mesh;
  }

  /** A concrete step outside every exterior door. */
  private steps(): THREE.Group {
    const g = new THREE.Group();
    g.name = "steps";
    for (const o of this.plan.openings) {
      if (o.type === "window") continue;
      const room = this.plan.rooms.find((r) => r.id === o.room);
      if (!room || !onFootprintEdge(this.plan, room, o)) continue;
      const step = 0.45;
      const half = o.width / 2 + 0.25;
      const t = EXTERIOR_WALL / 2;
      const m = material("concrete");
      if (o.side === "s" || o.side === "n") {
        const cx = this.x(room.x + o.offset + o.width / 2);
        const zEdge = o.side === "s" ? this.D / 2 + t : -this.D / 2 - t;
        const z0 = o.side === "s" ? zEdge : zEdge - step;
        this.box(cx - half, cx + half, -0.25, -0.02, z0, z0 + step, m, g);
      } else {
        const cz = this.z(room.y + o.offset + o.width / 2);
        const xEdge = o.side === "e" ? this.W / 2 + t : -this.W / 2 - t;
        const x0 = o.side === "e" ? xEdge : xEdge - step;
        this.box(x0, x0 + step, -0.25, -0.02, cz - half, cz + half, m, g);
      }
    }
    return g;
  }

  // --- roofs ---

  private roof(): THREE.Group {
    const { roof } = this.plan;
    const g = new THREE.Group();
    g.name = "roof";
    // Build with the ridge along x; for a ridge along y, swap the footprint and turn it 90°.
    const alongX = roof.ridge === "x";
    const W = alongX ? this.W : this.D;
    const D = alongX ? this.D : this.W;
    const inner = new THREE.Group();
    const p = THREE.MathUtils.degToRad(roof.pitch_deg);
    const o = roof.overhang;
    const t = EXTERIOR_WALL;
    const roofMat = material(this.plan.materials.roof);
    const glassRoof = this.plan.materials.roof === "glass";
    const H = this.H;
    const ex = W / 2 + t / 2 + o; // eave half-extents
    const ez = D / 2 + t / 2 + o;
    const drop = o * Math.tan(p);

    if (roof.type === "flat") {
      const slab = new THREE.BoxGeometry(2 * ex, 0.25, 2 * ez);
      slab.translate(0, H + 0.125, 0);
      metricUV(slab);
      inner.add(new THREE.Mesh(slab, roofMat));
      this.fascia(inner, ex, ez, H + 0.25, 0.25);
    } else if (roof.type === "gable" || roof.type === "shed") {
      const shed = roof.type === "shed";
      // Shed: one slope from the north (high) wall to the south (low) wall.
      const run = shed ? D + t : D / 2 + t / 2;
      const rise = run * Math.tan(p);
      const slabs: { zc: number; sign: number; length: number }[] = shed
        ? [{ zc: 0, sign: 1, length: (2 * ez) / Math.cos(p) }]
        : [
            { zc: ez / 2, sign: 1, length: ez / Math.cos(p) },
            { zc: -ez / 2, sign: -1, length: ez / Math.cos(p) },
          ];
      for (const s of slabs) {
        const thick = glassRoof ? 0.012 : ROOF_T;
        const geo = new THREE.BoxGeometry(2 * ex, thick, s.length);
        metricUV(geo);
        const mesh = new THREE.Mesh(geo, glassRoof ? this.glass : roofMat);
        mesh.rotation.x = s.sign * p;
        // Slab midpoint sits on the roof line; lift it by half its thickness along its normal.
        const yMid = shed ? H + rise / 2 : H + rise / 2 - drop / 2;
        mesh.position.set(0, yMid, s.zc);
        mesh.translateY(thick / 2);
        inner.add(mesh);
        if (glassRoof) {
          for (let x = -ex; x <= ex + 0.001; x += Math.max(0.9, (2 * ex) / Math.round(2 * ex))) {
            const rafter = new THREE.Mesh(
              new THREE.BoxGeometry(0.05, 0.06, s.length),
              this.frameMat,
            );
            rafter.rotation.x = s.sign * p;
            rafter.position.set(x, yMid, s.zc);
            rafter.translateY(0.03);
            inner.add(rafter);
          }
        }
      }
      // Gable (or shed side) walls filling the triangle above the wall tops.
      const zN = -(D / 2 + t / 2);
      const zS = D / 2 + t / 2;
      const tri = new THREE.Shape();
      if (shed) {
        tri.moveTo(zN, H);
        tri.lineTo(zS, H);
        tri.lineTo(zN, H + rise);
      } else {
        tri.moveTo(zN, H);
        tri.lineTo(zS, H);
        tri.lineTo(0, H + rise);
      }
      tri.closePath();
      const gableMat = this.glassWalls ? this.glass : this.ext;
      for (const sx of [-1, 1]) {
        const geo = new THREE.ExtrudeGeometry(tri, { depth: t, bevelEnabled: false });
        geo.rotateY(-Math.PI / 2); // shape x -> world z, extrude -> world -x
        geo.translate(sx * (W / 2) + t / 2, 0, 0);
        inner.add(new THREE.Mesh(geo, gableMat));
      }
      if (shed) {
        // The north wall continues up to the high side of the roof.
        const geo = new THREE.BoxGeometry(W + t, rise, t);
        geo.translate(0, H + rise / 2, zN);
        metricUV(geo);
        inner.add(new THREE.Mesh(geo, gableMat));
      }
      this.fascia(inner, ex, ez, shed ? H - drop : H - drop, 0.18, shed ? "s" : "ns");
    } else {
      inner.add(this.hipRoof(ex, ez, H - drop, p, roofMat));
      this.fascia(inner, ex, ez, H - drop, 0.18);
    }
    if (!alongX) inner.rotation.y = Math.PI / 2;
    g.add(inner);
    // Dormers: their faces come in the whole building's frame (heights over the ground floor).
    const lift = H - eaveHeight(this.plan);
    for (const d of dormerFaces(this.plan)) {
      const dg = new THREE.Group();
      dg.name = `dormer-${d.id}`;
      for (const f of d.walls)
        dg.add(polygonMesh(f, lift, this.glassWalls ? this.glass : this.ext));
      for (const f of d.roofs) dg.add(polygonMesh(f, lift, roofMat));
      dg.add(polygonMesh(d.window, lift, this.glass));
      g.add(dg);
    }
    return g;
  }

  /** Four sloped faces meeting at a ridge (or a point, on a square plan). */
  private hipRoof(ex: number, ez: number, y: number, p: number, mat: Mat): THREE.Mesh {
    const h = ez * Math.tan(p);
    const rl = Math.max(ex - ez, 0);
    const R = y + h;
    const v = (x: number, yy: number, z: number) => new THREE.Vector3(x, yy, z);
    const SW = v(-ex, y, ez),
      SE = v(ex, y, ez),
      NE = v(ex, y, -ez),
      NW = v(-ex, y, -ez);
    const RW = v(-rl, R, 0),
      RE = v(rl, R, 0);
    const faces: THREE.Vector3[][] = [
      [SW, SE, RE, RW], // south
      [NE, NW, RW, RE], // north
      [SE, NE, RE], // east
      [NW, SW, RW], // west
    ]; // prettier-ignore
    const pos: number[] = [];
    const uv: number[] = [];
    for (const f of faces) {
      const tris =
        f.length === 4
          ? [
              [0, 1, 2],
              [0, 2, 3],
            ]
          : [[0, 1, 2]];
      // UVs on the face plane: u along the eave, v up the slope (metres).
      const u = f[1].clone().sub(f[0]).normalize();
      const n = f[1].clone().sub(f[0]).cross(f[2].clone().sub(f[0])).normalize();
      const w = n.clone().cross(u).normalize();
      for (const tri of tris) {
        for (const i of tri) {
          pos.push(f[i].x, f[i].y, f[i].z);
          const d = f[i].clone().sub(f[0]);
          uv.push(d.dot(u), d.dot(w));
        }
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
    geo.computeVertexNormals();
    // Faces wind outward (checked), so the shared roof material stays single-sided.
    return new THREE.Mesh(geo, mat);
  }

  /** Fascia boards along the eaves. */
  private fascia(g: THREE.Object3D, ex: number, ez: number, y: number, h: number, sides = "nsew") {
    const t = 0.04;
    const add = (geo: THREE.BoxGeometry) => {
      metricUV(geo);
      g.add(new THREE.Mesh(geo, this.trim));
    };
    if (sides.includes("s"))
      add(new THREE.BoxGeometry(2 * ex, h, t).translate(0, y - h / 2 + 0.06, ez));
    if (sides.includes("n"))
      add(new THREE.BoxGeometry(2 * ex, h, t).translate(0, y - h / 2 + 0.06, -ez));
    if (sides.includes("e"))
      add(new THREE.BoxGeometry(t, h, 2 * ez).translate(ex, y - h / 2 + 0.06, 0));
    if (sides.includes("w"))
      add(new THREE.BoxGeometry(t, h, 2 * ez).translate(-ex, y - h / 2 + 0.06, 0));
  }
}

function onFootprintEdge(plan: BuildingPlan, room: Room, o: Opening): boolean {
  if (o.side === "n") return room.y < 0.01;
  if (o.side === "s") return Math.abs(room.y + room.d - plan.depth) < 0.01;
  if (o.side === "w") return room.x < 0.01;
  return Math.abs(room.x + room.w - plan.width) < 0.01;
}

/**
 * UVs in metres from each vertex's position, projected along its face normal, so textures
 * repeat at real size and line up across separate wall pieces.
 */
/**
 * A basement's walkout: a 3′-0″ × 6′-8″ door and a small slab outside it, standing on the
 * basement floor (y = 0) and facing north (−z), just off the plinth's outside face.
 */
export function walkoutDoor(): THREE.Group {
  const g = new THREE.Group();
  g.name = "walkout";
  const w = 0.914;
  const h = 2.032;
  const door = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.05), paint("#4f3726", 0.5));
  door.position.set(0, h / 2, -0.09);
  const frame = new THREE.Mesh(new THREE.BoxGeometry(w + 0.12, h + 0.06, 0.04), paint("#e8e4da"));
  frame.position.set(0, (h + 0.06) / 2, -0.07);
  const pad = new THREE.Mesh(new THREE.BoxGeometry(w + 0.6, 0.1, 1.0), material("concrete"));
  pad.position.set(0, -0.03, -0.6);
  g.add(frame, door, pad);
  return g;
}

/** A planar polygon (fan-triangulated, convex) as a two-sided mesh, metric UVs on its plane. */
function polygonMesh(pts: P3[], lift: number, mat: Mat): THREE.Mesh {
  const v = pts.map(([x, y, z]) => new THREE.Vector3(x, y + lift, z));
  const u = v[1].clone().sub(v[0]).normalize();
  const n = v[1].clone().sub(v[0]).cross(v[2].clone().sub(v[0])).normalize();
  const w = n.clone().cross(u).normalize();
  const pos: number[] = [];
  const uv: number[] = [];
  for (let i = 1; i < v.length - 1; i++) {
    for (const p of [v[0], v[i], v[i + 1]]) {
      pos.push(p.x, p.y, p.z);
      const d = p.clone().sub(v[0]);
      uv.push(d.dot(u), d.dot(w));
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  geo.computeVertexNormals();
  const m = Array.isArray(mat) ? mat[0] : mat;
  const two = (m as THREE.Material).clone();
  two.side = THREE.DoubleSide;
  const mesh = new THREE.Mesh(geo, two);
  mesh.castShadow = true;
  return mesh;
}

export function metricUV(geo: THREE.BufferGeometry) {
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const nor = geo.attributes.normal as THREE.BufferAttribute;
  const uv = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    const nx = Math.abs(nor.getX(i));
    const ny = Math.abs(nor.getY(i));
    const nz = Math.abs(nor.getZ(i));
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    if (ny >= nx && ny >= nz) {
      uv[i * 2] = x;
      uv[i * 2 + 1] = z;
    } else if (nx >= nz) {
      uv[i * 2] = z;
      uv[i * 2 + 1] = y;
    } else {
      uv[i * 2] = x;
      uv[i * 2 + 1] = y;
    }
  }
  geo.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
}

/**
 * A panelled door leaf, hinge edge at x = 0, running to x = len, bottom at y = 0, centred on
 * z: stiles and rails standing a few millimetres proud of thinner panels on both faces.
 */
function doorLeaf(len: number, height: number, mat: Mat): THREE.Group {
  const g = new THREE.Group();
  const add = (x0: number, x1: number, y0: number, y1: number, depth: number) => {
    const geo = new THREE.BoxGeometry(x1 - x0, y1 - y0, depth);
    geo.translate((x0 + x1) / 2, (y0 + y1) / 2, 0);
    g.add(new THREE.Mesh(geo, mat));
  };
  const stile = Math.min(0.11, len * 0.15);
  add(0, len, 0, height, 0.03); // the panels
  add(0, stile, 0, height, 0.044);
  add(len - stile, len, 0, height, 0.044);
  add(stile, len - stile, height - 0.11, height, 0.044); // top rail
  add(stile, len - stile, 0, 0.2, 0.044); // bottom rail
  add(stile, len - stile, height * 0.45, height * 0.45 + 0.1, 0.044); // lock rail
  return g;
}
