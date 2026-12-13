import * as THREE from "three";
import type { NoteEdit } from "../terrain/edits";

/**
 * Notes pinned on the land: a thin post from the ground and, on top, the note's text on a
 * label that stays the same size on screen however far the camera is.
 */

const POST = 4;
const FONT = 28;
const PAD = 10;
const MAX_CHARS = 34;

/** The note's first lines, wrapped to the label's width. */
function lines(text: string): string[] {
  const out: string[] = [];
  for (const para of text.trim().split("\n")) {
    let line = "";
    for (const word of para.split(/\s+/)) {
      if (line && (line + " " + word).length > MAX_CHARS) {
        out.push(line);
        line = word;
      } else line = line ? `${line} ${word}` : word;
    }
    if (line) out.push(line);
  }
  if (out.length > 4) return [...out.slice(0, 3), `${out[3].slice(0, MAX_CHARS - 1)}…`];
  return out.length ? out : ["Note"];
}

function label(text: string, selected: boolean): THREE.Sprite {
  const rows = lines(text);
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d")!;
  ctx.font = `${FONT}px system-ui, sans-serif`;
  const w = Math.ceil(Math.max(...rows.map((r) => ctx.measureText(r).width)) + 2 * PAD);
  const h = rows.length * FONT * 1.25 + 2 * PAD;
  canvas.width = w;
  canvas.height = h;
  ctx.font = `${FONT}px system-ui, sans-serif`;
  ctx.fillStyle = selected ? "rgba(242,193,78,0.95)" : "rgba(15,21,18,0.82)";
  ctx.beginPath();
  ctx.roundRect(0, 0, w, h, 10);
  ctx.fill();
  ctx.fillStyle = selected ? "#0f1512" : "#ffffff";
  ctx.textBaseline = "top";
  rows.forEach((r, i) => ctx.fillText(r, PAD, PAD + i * FONT * 1.25));
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(
    new THREE.SpriteMaterial({ map: tex, depthTest: false, sizeAttenuation: false }),
  );
  // Screen-sized: a text row stays about 14 px high on a 1000 px view, at any distance.
  const k = 0.0005;
  sprite.scale.set(w * k, h * k, 1);
  sprite.center.set(0, 0);
  sprite.renderOrder = 12;
  return sprite;
}

export function buildNotes(
  notes: NoteEdit[],
  heightAt: (x: number, z: number) => number | null,
  selectedId: string | null,
): THREE.Group {
  const group = new THREE.Group();
  const postMat = new THREE.LineBasicMaterial({ color: "#f2c14e" });
  for (const n of notes) {
    const y = heightAt(n.shape.x, n.shape.z) ?? 0;
    const post = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(n.shape.x, y, n.shape.z),
        new THREE.Vector3(n.shape.x, y + POST, n.shape.z),
      ]),
      postMat,
    );
    const tag = label(n.text, n.id === selectedId);
    tag.position.set(n.shape.x, y + POST, n.shape.z);
    group.add(post, tag);
  }
  return group;
}

export function disposeNotes(group: THREE.Group) {
  group.traverse((o) => {
    const m = o as THREE.Line | THREE.Sprite;
    // Sprites share three's one quad: only the posts' lines own their geometry.
    if (m instanceof THREE.Line) m.geometry.dispose();
    const mat = m.material as THREE.Material & { map?: THREE.Texture | null };
    mat?.map?.dispose();
    mat?.dispose();
  });
}
