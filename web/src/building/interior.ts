import * as THREE from "three";
import {
  EXTERIOR_WALL,
  INTERIOR_WALL,
  isExterior,
  openingSpan,
  sideSegment,
  type BuildingPlan,
  type Room,
  type Side,
} from "./plan";
import { paint } from "./materials";

/**
 * The finishing that makes a room read as real when you stand in it (Phase 7):
 * - skirting boards along every wall, broken at doorways;
 * - soft darkening where walls meet the floor and the ceiling (the occlusion real rooms have
 *   in their corners, baked as gradient strips instead of computed every frame);
 * - a ceiling light per room: the fitting always, the light itself only while someone walks
 *   inside (each light costs every material a little, so they stay off from outside).
 *
 * Same frame as the building: origin at the footprint centre, x east, y up, z south.
 */

const SIDES: Side[] = ["n", "s", "e", "w"];
const SKIRT_H = 0.09;
const SKIRT_T = 0.015;
const FLOOR_AO = 0.38; // how far the floor darkening reaches from the wall, m
const CEILING_AO = 0.3;

let aoTexture: THREE.Texture | null = null;

/** Black, fading from 55% at the wall to nothing (v = 0 at the wall). */
function aoGradient(): THREE.Texture {
  if (aoTexture) return aoTexture;
  const canvas = document.createElement("canvas");
  canvas.width = 4;
  canvas.height = 64;
  const ctx = canvas.getContext("2d")!;
  const g = ctx.createLinearGradient(0, 0, 0, 64);
  g.addColorStop(0, "rgba(0,0,0,0.55)");
  g.addColorStop(0.2, "rgba(0,0,0,0.28)");
  g.addColorStop(0.5, "rgba(0,0,0,0.09)");
  g.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 4, 64);
  aoTexture = new THREE.CanvasTexture(canvas);
  return aoTexture;
}

const aoMaterial = () =>
  new THREE.MeshBasicMaterial({
    map: aoGradient(),
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
    side: THREE.DoubleSide,
  });

/** The inner face of a room side: how far in from the side's centre line the wall surface is. */
function inset(plan: BuildingPlan, room: Room, side: Side) {
  return (isExterior(plan, sideSegment(room, side)) ? EXTERIOR_WALL : INTERIOR_WALL) / 2;
}

/** Stretches of a room side not taken by doorways, in plan metres along the side. */
function solidSpans(plan: BuildingPlan, room: Room, side: Side): [number, number][] {
  const seg = sideSegment(room, side);
  const gaps = plan.openings
    .filter((o) => o.type !== "window")
    .map((o) => openingSpan(plan, o))
    .filter((s) => s && s.orient === seg.orient && Math.abs(s.at - seg.at) < 0.01)
    .map((s) => [Math.max(seg.from, s!.from), Math.min(seg.to, s!.to)] as [number, number])
    .filter(([a, b]) => b > a)
    .sort((a, b) => a[0] - b[0]);
  const out: [number, number][] = [];
  let cursor = seg.from;
  for (const [a, b] of gaps) {
    if (a > cursor) out.push([cursor, a]);
    cursor = Math.max(cursor, b);
  }
  if (seg.to > cursor) out.push([cursor, seg.to]);
  return out;
}

/**
 * A flat strip along a room side at height y, from the wall face `reach` metres into the
 * room; the gradient's dark end (v = 0) is at the wall.
 */
function strip(
  plan: BuildingPlan,
  room: Room,
  side: Side,
  y: number,
  reach: number,
  mat: THREE.Material,
) {
  const seg = sideSegment(room, side);
  const W = plan.width / 2;
  const D = plan.depth / 2;
  const i = inset(plan, room, side);
  const into = side === "n" || side === "w" ? 1 : -1; // direction into the room
  const wall = seg.at + into * i;
  const edge = wall + into * reach;
  // [x, z] in plan metres for (along, across) on this side.
  const pt = (u: number, at: number) => (seg.orient === "h" ? [u - W, at - D] : [at - W, u - D]);
  const corners = [pt(seg.from, wall), pt(seg.to, wall), pt(seg.from, edge), pt(seg.to, edge)];
  const geo = new THREE.BufferGeometry();
  geo.setAttribute(
    "position",
    new THREE.Float32BufferAttribute(
      corners.flatMap(([x, z]) => [x, y, z]),
      3,
    ),
  );
  geo.setAttribute("uv", new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1, 1, 1], 2));
  geo.setIndex([0, 2, 1, 1, 2, 3]);
  return new THREE.Mesh(geo, mat);
}

export function interiorFinish(plan: BuildingPlan) {
  const finish = new THREE.Group();
  finish.name = "finish";
  const ceilingExtras = new THREE.Group();
  const lights = new THREE.Group();
  lights.name = "room-lights";
  lights.visible = false;
  if (plan.materials.exterior === "glass") return { finish, ceilingExtras, lights };

  const H = plan.wall_height;
  const W = plan.width / 2;
  const D = plan.depth / 2;
  const skirting = paint("#efece4", 0.5);
  const floorAo = aoMaterial();
  const ceilingAo = aoMaterial();
  ceilingAo.opacity = 0.3; // ceilings get bounce light from the floor; keep their corners soft
  const fitting = new THREE.MeshStandardMaterial({
    color: "#fff8ec",
    emissive: "#ffe0b0",
    emissiveIntensity: 1.5,
  });
  const fittingGeo = new THREE.CylinderGeometry(0.17, 0.2, 0.05, 24);

  for (const room of plan.rooms) {
    for (const side of SIDES) {
      finish.add(strip(plan, room, side, 0.003, FLOOR_AO, floorAo));
      ceilingExtras.add(strip(plan, room, side, H - 0.003, CEILING_AO, ceilingAo));
      // Skirting: thin boards against the wall face, broken at doorways.
      const seg = sideSegment(room, side);
      const i = inset(plan, room, side) + SKIRT_T / 2;
      for (const [a, b] of solidSpans(plan, room, side)) {
        const len = b - a;
        if (len < 0.05) continue;
        const along = seg.orient === "h";
        const geo = new THREE.BoxGeometry(along ? len : SKIRT_T, SKIRT_H, along ? SKIRT_T : len);
        const board = new THREE.Mesh(geo, skirting);
        const mid = (a + b) / 2;
        const sign = side === "n" || side === "w" ? 1 : -1; // into the room
        if (along) board.position.set(mid - W, SKIRT_H / 2, seg.at - D + sign * i);
        else board.position.set(seg.at - W + sign * i, SKIRT_H / 2, mid - D);
        finish.add(board);
      }
    }
    // Ceiling light: a warm ~2700 K lamp, brighter in bigger rooms. Its intensity is on the
    // scene's daylight scale (the sun is 3.2), not in real candela: indoors the view's
    // exposure lifts a little, as eyes adapt, rather than the lamps outshining the sun.
    const cx = room.x + room.w / 2 - W;
    const cz = room.y + room.d / 2 - D;
    const lamp = new THREE.Mesh(fittingGeo, fitting);
    lamp.position.set(cx, H - 0.03, cz);
    ceilingExtras.add(lamp);
    const area = room.w * room.d;
    const light = new THREE.PointLight(
      "#ffd9a8",
      15 + area * 1.5,
      Math.hypot(room.w, room.d) * 1.4,
      2,
    );
    light.position.set(cx, H - 0.3, cz);
    lights.add(light);
  }
  return { finish, ceilingExtras, lights };
}
