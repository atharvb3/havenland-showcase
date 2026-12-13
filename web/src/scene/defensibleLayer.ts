import * as THREE from "three";
import { Line2 } from "three/examples/jsm/lines/Line2.js";
import { LineGeometry } from "three/examples/jsm/lines/LineGeometry.js";
import { LineMaterial } from "three/examples/jsm/lines/LineMaterial.js";
import { ZONES, zoneOutline, type Footprint } from "../building/defensible";
import { sampleRing } from "./boundary";

/** Defensible-space zone outlines around each building, draped on the land. */
export function buildDefensible(
  buildings: Footprint[],
  heightAt: (x: number, z: number) => number | null,
): { object: THREE.Object3D; dispose(): void } {
  const group = new THREE.Group();
  group.name = "defensible-space";
  const parts: { dispose(): void }[] = [];
  for (const b of buildings) {
    for (const zone of ZONES) {
      const pts = sampleRing(zoneOutline(b, zone.outerM), heightAt);
      const geo = new LineGeometry();
      geo.setPositions(pts.flatMap((p) => [p.x, p.y + 0.3, p.z]));
      const mat = new LineMaterial({
        color: zone.color,
        linewidth: zone.id === 2 ? 2 : 3,
        dashed: zone.id === 2,
        dashSize: 2,
        gapSize: 1.2,
        transparent: true,
        opacity: 0.95,
        depthWrite: false,
        toneMapped: false,
      });
      const line = new Line2(geo, mat);
      if (zone.id === 2) line.computeLineDistances();
      line.renderOrder = 4;
      line.onBeforeRender = (renderer) => renderer.getSize(mat.resolution);
      group.add(line);
      parts.push(geo, mat);
    }
  }
  return {
    object: group,
    dispose() {
      for (const p of parts) p.dispose();
    },
  };
}

/** A dashed ring draped on the land (for setback distances). */
export function ringLine(
  pts: [number, number][],
  heightAt: (x: number, z: number) => number | null,
  color: string,
): Line2 {
  const geo = new LineGeometry();
  geo.setPositions(sampleRing(pts, heightAt).flatMap((p) => [p.x, p.y + 0.3, p.z]));
  const mat = new LineMaterial({
    color,
    linewidth: 2.5,
    dashed: true,
    dashSize: 1.5,
    gapSize: 1,
    transparent: true,
    depthWrite: false,
    toneMapped: false,
  });
  const line = new Line2(geo, mat);
  line.computeLineDistances();
  line.renderOrder = 4;
  line.onBeforeRender = (renderer) => renderer.getSize(mat.resolution);
  return line;
}
