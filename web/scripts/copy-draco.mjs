// Runs in: Node 20+ (npm postinstall). Copies three.js's DRACO mesh decoders into public/draco/
// so Google's compressed 3D Tiles decode locally instead of from a CDN.
import { cp, mkdir } from "node:fs/promises";

const src = new URL("../node_modules/three/examples/jsm/libs/draco/gltf/", import.meta.url);
const dest = new URL("../public/draco/", import.meta.url);
await mkdir(dest, { recursive: true });
await cp(src, dest, { recursive: true });
console.log("copied DRACO decoders to public/draco/");
