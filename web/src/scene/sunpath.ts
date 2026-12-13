import * as THREE from "three";
import { Line2 } from "three/examples/jsm/lines/Line2.js";
import { LineGeometry } from "three/examples/jsm/lines/LineGeometry.js";
import { LineMaterial } from "three/examples/jsm/lines/LineMaterial.js";
import { atSolarHour, daylightHours, sunDirection } from "./sun";

/**
 * A sun-path diagram over a point: the sun's track across the sky on the June and December
 * solstices and the March equinox, as arcs on a dome, with a tick at each solar hour and a
 * compass ring on the ground. The arcs are the real sun positions for the site's latitude
 * (the same calculation that places the sun), so a building's orientation can be read off
 * them: which walls and windows the summer and winter sun reach, and when.
 */

export interface SunPathDay {
  id: string;
  label: string;
  day: Date;
  color: string;
}

export function sunPathDays(year: number): SunPathDay[] {
  return [
    { id: "jun", label: "Jun 21", day: new Date(Date.UTC(year, 5, 21)), color: "#f2b33d" },
    { id: "mar", label: "Mar 20 / Sep 22", day: new Date(Date.UTC(year, 2, 20)), color: "#e9e3d2" },
    { id: "dec", label: "Dec 21", day: new Date(Date.UTC(year, 11, 21)), color: "#7fb3e0" },
  ];
}

/** Points of the sun's track (unit directions, above the horizon) every `stepH` hours. */
export function sunTrack(lat: number, lon: number, day: Date, stepH = 0.1): THREE.Vector3[] {
  const hours = daylightHours(lat, lon, day);
  const [from, to] = hours ? [hours.sunrise, hours.sunset] : [0, 24];
  const out: THREE.Vector3[] = [];
  for (let h = from; h <= to + 1e-9; h += stepH) {
    const d = sunDirection(lat, lon, atSolarHour(day, lon, h));
    if (d.y >= -0.01) out.push(d);
  }
  return out;
}

export interface SunPathLayer {
  group: THREE.Group;
  setCenter(p: THREE.Vector3): void;
  /** Mark where the sun is now (the dock's day and hour); hidden below the horizon. */
  setSun(dir: THREE.Vector3): void;
  dispose(): void;
}

export function buildSunPath(lat: number, lon: number, radius: number, year: number): SunPathLayer {
  const group = new THREE.Group();
  group.name = "sun-path";
  const disposables: { dispose(): void }[] = [];

  const line = (pts: THREE.Vector3[], color: string, width: number, dashed = false) => {
    const geo = new LineGeometry();
    geo.setPositions(pts.flatMap((p) => [p.x, p.y, p.z]));
    const mat = new LineMaterial({
      color,
      linewidth: width,
      transparent: true,
      opacity: 0.95,
      depthTest: false,
      dashed,
      dashSize: radius * 0.04,
      gapSize: radius * 0.03,
      toneMapped: false,
    });
    const l = new Line2(geo, mat);
    if (dashed) l.computeLineDistances();
    l.onBeforeRender = (renderer) => renderer.getSize(mat.resolution);
    l.renderOrder = 10;
    group.add(l);
    disposables.push(geo, mat);
    return l;
  };

  // Ground compass ring with N / E / S / W ticks.
  const ring: THREE.Vector3[] = [];
  for (let a = 0; a <= 360; a += 3) {
    const r = (a * Math.PI) / 180;
    ring.push(new THREE.Vector3(Math.sin(r) * radius, 0.05, -Math.cos(r) * radius));
  }
  line(ring, "#ffffff", 1.5, true);

  const sprites = new THREE.Group();
  group.add(sprites);
  const label = (text: string, pos: THREE.Vector3, color = "#ffffff", size = 1) => {
    const canvas = document.createElement("canvas");
    canvas.width = 256;
    canvas.height = 64;
    const ctx = canvas.getContext("2d")!;
    ctx.font = "600 34px Inter, system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.lineWidth = 6;
    ctx.strokeStyle = "rgba(15,21,18,0.75)";
    ctx.strokeText(text, 128, 32);
    ctx.fillStyle = color;
    ctx.fillText(text, 128, 32);
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    const mat = new THREE.SpriteMaterial({ map: tex, depthTest: false, toneMapped: false });
    const s = new THREE.Sprite(mat);
    s.position.copy(pos);
    const h = radius * 0.07 * size;
    s.scale.set(h * 4, h, 1);
    s.renderOrder = 11;
    sprites.add(s);
    disposables.push(tex, mat);
  };
  for (const [t, a] of [
    ["N", 0],
    ["E", 90],
    ["S", 180],
    ["W", 270],
  ] as const) {
    const r = (a * Math.PI) / 180;
    label(
      t,
      new THREE.Vector3(Math.sin(r), 0, -Math.cos(r)).multiplyScalar(radius * 1.1),
      "#ffffff",
      1.2,
    );
  }

  // The day arcs, with a dot and label at each solar hour.
  const dotGeo = new THREE.SphereGeometry(radius * 0.012, 12, 8);
  disposables.push(dotGeo);
  for (const d of sunPathDays(year)) {
    const track = sunTrack(lat, lon, d.day).map((v) => v.clone().multiplyScalar(radius));
    if (track.length < 2) continue;
    line(track, d.color, 3);
    const dotMat = new THREE.MeshBasicMaterial({
      color: d.color,
      depthTest: false,
      toneMapped: false,
    });
    disposables.push(dotMat);
    for (let h = 6; h <= 18; h++) {
      const v = sunDirection(lat, lon, atSolarHour(d.day, lon, h));
      if (v.y < 0) continue;
      const dot = new THREE.Mesh(dotGeo, dotMat);
      dot.position.copy(v).multiplyScalar(radius);
      dot.renderOrder = 11;
      group.add(dot);
      if (d.id === "jun" && h % 3 === 0) {
        label(`${h}:00`, v.clone().multiplyScalar(radius * 1.07), d.color, 0.8);
      }
    }
    // The day's name at its noon point.
    const noon = sunDirection(lat, lon, atSolarHour(d.day, lon, 12));
    label(
      d.label,
      noon
        .clone()
        .multiplyScalar(radius * 1.12)
        .add(new THREE.Vector3(0, radius * 0.03, 0)),
      d.color,
      0.8,
    );
  }

  // The sun now: a bright disc with a line down to the centre, so its bearing reads on the ring.
  const sunMat = new THREE.MeshBasicMaterial({
    color: "#fff3c4",
    depthTest: false,
    toneMapped: false,
  });
  const sunNow = new THREE.Mesh(new THREE.SphereGeometry(radius * 0.035, 20, 12), sunMat);
  sunNow.renderOrder = 12;
  // One fixed ray up the dome's radius, turned toward the sun (no new buffers per update).
  const rayGeo = new LineGeometry();
  rayGeo.setPositions([0, 0.05, 0, 0, radius, 0]);
  const rayMat = new LineMaterial({
    color: "#fff3c4",
    linewidth: 1.5,
    transparent: true,
    opacity: 0.8,
    depthTest: false,
    dashed: true,
    dashSize: radius * 0.03,
    gapSize: radius * 0.02,
    toneMapped: false,
  });
  const ray = new Line2(rayGeo, rayMat);
  ray.computeLineDistances();
  const up = new THREE.Vector3(0, 1, 0);
  ray.onBeforeRender = (renderer) => renderer.getSize(rayMat.resolution);
  ray.renderOrder = 12;
  group.add(sunNow, ray);
  disposables.push(sunNow.geometry, sunMat, rayGeo, rayMat);

  return {
    group,
    setCenter(p) {
      group.position.copy(p);
    },
    setSun(dir) {
      const above = dir.y > 0;
      sunNow.visible = ray.visible = above;
      if (!above) return;
      sunNow.position.copy(dir).multiplyScalar(radius);
      ray.quaternion.setFromUnitVectors(up, dir.clone().normalize());
    },
    dispose() {
      for (const d of disposables) d.dispose();
    },
  };
}
