import * as THREE from "three";

/**
 * Fine grain for the ground up close: a 0.3 m photo is a smear at your feet. A tiling noise
 * texture modulates the photo's brightness (never its colour) within ~90 m of the camera and
 * fades out beyond, so the land keeps exactly its photo look from any normal distance.
 */
let grain: THREE.Texture | null = null;

export function grainTexture(): THREE.Texture {
  if (grain) return grain;
  const size = 256;
  const data = new Uint8Array(size * size * 4);
  const rand = (x: number, y: number, s: number) => {
    const h = Math.sin(x * 127.1 + y * 311.7 + s * 74.7) * 43758.5453;
    return h - Math.floor(h);
  };
  // Value noise, wrapping, in a few octaves: clumps of grass and soil, then grit.
  const octave = (x: number, y: number, cells: number, s: number) => {
    const fx = (x / size) * cells;
    const fy = (y / size) * cells;
    const x0 = Math.floor(fx);
    const y0 = Math.floor(fy);
    const tx = fx - x0;
    const ty = fy - y0;
    const v = (i: number, j: number) => rand((x0 + i) % cells, (y0 + j) % cells, s);
    const sx = tx * tx * (3 - 2 * tx);
    const sy = ty * ty * (3 - 2 * ty);
    return (
      (v(0, 0) * (1 - sx) + v(1, 0) * sx) * (1 - sy) + (v(0, 1) * (1 - sx) + v(1, 1) * sx) * sy
    );
  };
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const n =
        octave(x, y, 8, 1) * 0.4 +
        octave(x, y, 32, 2) * 0.3 +
        octave(x, y, 128, 3) * 0.2 +
        rand(x, y, 4) * 0.1;
      const v = Math.round(n * 255);
      data.set([v, v, v, 255], (y * size + x) * 4);
    }
  }
  grain = new THREE.DataTexture(data, size, size);
  grain.wrapS = grain.wrapT = THREE.RepeatWrapping;
  grain.magFilter = THREE.LinearFilter;
  grain.minFilter = THREE.LinearMipmapLinearFilter;
  grain.generateMipmaps = true;
  grain.needsUpdate = true;
  return grain;
}

export function addGroundGrain(material: THREE.MeshBasicMaterial) {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.grainMap = { value: grainTexture() };
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vGrainPos;")
      .replace(
        "#include <begin_vertex>",
        "#include <begin_vertex>\nvGrainPos = (modelMatrix * vec4(transformed, 1.0)).xyz;",
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        "#include <common>\nuniform sampler2D grainMap;\nvarying vec3 vGrainPos;",
      )
      .replace(
        "#include <map_fragment>",
        `#include <map_fragment>
        float grainFade = 1.0 - smoothstep(12.0, 90.0, length(vGrainPos - cameraPosition));
        float g = texture2D(grainMap, vGrainPos.xz / 6.0).r * 0.55
                + texture2D(grainMap, vGrainPos.xz / 1.1).r * 0.45;
        diffuseColor.rgb *= mix(1.0, 0.62 + 0.76 * g, grainFade);`,
      );
  };
}
