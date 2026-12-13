import * as THREE from "three";
import { LineMaterial } from "three/examples/jsm/lines/LineMaterial.js";
import { LineSegments2 } from "three/examples/jsm/lines/LineSegments2.js";
import { LineSegmentsGeometry } from "three/examples/jsm/lines/LineSegmentsGeometry.js";
import { contourLines } from "../terrain/contours";
import { channels, flowAccumulation } from "../terrain/flow";

/**
 * Terrain analysis drawn on the land: contour lines and water-flow channels, both computed in
 * the browser from the parcel square's elevation grid (the same grid the land is built from).
 */

export interface LandGrid {
  heights: Float32Array;
  n: number;
  radius: number;
  /** Height that sits at y = 0 in the scene. */
  base: number;
}

export interface Overlay {
  object: THREE.Object3D;
  dispose(): void;
}

const LIFT = 0.25; // metres above the ground, clear of the terrain mesh's own triangles

function segments(positions: Float32Array, color: string, width: number, opacity: number) {
  const geo = new LineSegmentsGeometry();
  geo.setPositions(positions);
  const mat = new LineMaterial({
    color,
    linewidth: width,
    transparent: true,
    opacity,
    depthWrite: false,
    toneMapped: false,
  });
  const lines = new LineSegments2(geo, mat);
  lines.renderOrder = 3;
  lines.onBeforeRender = (renderer) => renderer.getSize(mat.resolution);
  return { lines, dispose: () => (geo.dispose(), mat.dispose()) };
}

export function buildContours(grid: LandGrid): Overlay & { interval: number } {
  const { minor, index, interval } = contourLines(grid.heights, grid.n, grid.radius);
  for (const arr of [minor, index])
    for (let i = 1; i < arr.length; i += 3) arr[i] += LIFT - grid.base;
  const thin = segments(minor, "#fff6dc", 1, 0.55);
  const bold = segments(index, "#fff6dc", 2.2, 0.85);
  const group = new THREE.Group();
  group.name = "contours";
  group.add(thin.lines, bold.lines);
  return {
    object: group,
    interval,
    dispose() {
      thin.dispose();
      bold.dispose();
    },
  };
}

/** Channel classes by draining area: at least 0.5 acre, 1 ha, 10 ha. */
export const FLOW_CLASSES = [
  { min: 2_000, label: "0.5 acre +", width: 1.5, color: "#7cc4ff" },
  { min: 10_000, label: "1 ha +", width: 3, color: "#3d9bff" },
  { min: 100_000, label: "10 ha +", width: 5, color: "#1565d8" },
] as const;

export interface FlowStats {
  /** The biggest draining area reaching any cell in the square, m². */
  maxAreaM2: number;
}

export function buildFlow(grid: LandGrid): Overlay & { stats: FlowStats } {
  const { heights, n, radius, base } = grid;
  const cell = (2 * radius) / (n - 1);
  const flow = flowAccumulation(heights, n, cell);
  const { segs, areas } = channels(flow, n, radius, FLOW_CLASSES[0].min);
  const at = (x: number, z: number) => {
    const c = Math.round((x + radius) / cell);
    const r = Math.round((z + radius) / cell);
    return heights[r * n + c] - base + LIFT + 0.1;
  };
  const group = new THREE.Group();
  group.name = "water-flow";
  const parts: { dispose(): void }[] = [];
  FLOW_CLASSES.forEach((cls, k) => {
    const next = FLOW_CLASSES[k + 1]?.min ?? Infinity;
    const pos: number[] = [];
    for (let i = 0; i < areas.length; i++) {
      if (areas[i] < cls.min || areas[i] >= next) continue;
      const [x0, z0, x1, z1] = segs.subarray(i * 4, i * 4 + 4);
      pos.push(x0, at(x0, z0), z0, x1, at(x1, z1), z1);
    }
    if (!pos.length) return;
    const s = segments(new Float32Array(pos), cls.color, cls.width, 0.95);
    group.add(s.lines);
    parts.push(s);
  });
  let maxArea = 0;
  for (const a of flow.area) if (a > maxArea) maxArea = a;
  return {
    object: group,
    stats: { maxAreaM2: maxArea },
    dispose() {
      for (const p of parts) p.dispose();
    },
  };
}
