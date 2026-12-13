import type { Block, SceneSettings } from "../api/types";

/**
 * Share a sandbox build (or a land layout's buildings, see landLayoutToBuild) as a link: the build's blocks (with their plans) and scene settings,
 * compressed (deflate) into the URL's #build= fragment. No server keeps it; whoever opens the
 * link gets their own copy to remix. The fragment never reaches a server, so nothing is
 * published.
 */

export const VERSION = 1;
const MAX_BLOCKS = 500;
/** Saved versions that travel with a link: their buildings, to flip between. */
export const MAX_SHARED_VERSIONS = 10;

export interface SharedVersion {
  name: string;
  blocks: Block[];
}

export interface SharedBuild {
  v: number;
  name: string;
  plot: string;
  blocks: Block[];
  scene: SceneSettings;
  /**
   * "land" when the buildings came from a real-land layout: the recipient gets a sandbox remix
   * of the buildings on the flat plot, and nothing about the land or its site comes along.
   */
  origin?: "land";
  /** The layout's saved versions (buildings only), opened as the remix's versions. */
  versions?: SharedVersion[];
}

/** A land layout's buildings only, as a build anyone can open on the sandbox's flat plot. */
export const LAND_SHARE_NAME = "Buildings from a land layout";

/**
 * A real-land layout as a shareable build: the blocks recentred on their middle (so they sit
 * on the flat plot rather than hundreds of metres off it), at ground level, with the flat
 * plot's 1 unit = 1 m. No site name, location, parcel, terrain or site data travel: the
 * layout frame is metres around the site point, so recentring also drops where it was.
 */
export function landLayoutToBuild(
  blocks: Block[],
  versions: SharedVersion[] = [],
): Omit<SharedBuild, "v"> {
  // One centre for the layout and its versions, so they still line up with each other.
  const all = blocks.length ? blocks : versions.flatMap((v) => v.blocks);
  const xs = all.map((b) => b.position[0]);
  const zs = all.map((b) => b.position[2]);
  const cx = xs.length ? (Math.min(...xs) + Math.max(...xs)) / 2 : 0;
  const cz = zs.length ? (Math.min(...zs) + Math.max(...zs)) / 2 : 0;
  const recentre = (bs: Block[]) =>
    bs.map((b) => ({
      ...b,
      position: [b.position[0] - cx, 0, b.position[2] - cz] as [number, number, number],
    }));
  return {
    name: LAND_SHARE_NAME,
    plot: "flat",
    blocks: recentre(blocks),
    scene: { flip: true, ground_y: null, units_per_m: 1 },
    origin: "land",
    ...(versions.length
      ? {
          versions: versions
            .slice(0, MAX_SHARED_VERSIONS)
            .map((v) => ({ name: v.name, blocks: recentre(v.blocks) })),
        }
      : {}),
  };
}

async function pipe(bytes: Uint8Array, stream: CompressionStream | DecompressionStream) {
  const out = new Response(new Blob([bytes as BlobPart]).stream().pipeThrough(stream));
  return new Uint8Array(await out.arrayBuffer());
}

function toBase64Url(bytes: Uint8Array): string {
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64Url(s: string): Uint8Array {
  const b64 = s.replace(/-/g, "+").replace(/_/g, "/");
  const bin = atob(b64 + "=".repeat((4 - (b64.length % 4)) % 4));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}

export async function encodeBuild(build: Omit<SharedBuild, "v">): Promise<string> {
  const json = JSON.stringify({ v: VERSION, ...build });
  return toBase64Url(
    await pipe(new TextEncoder().encode(json), new CompressionStream("deflate-raw")),
  );
}

/** Decode a #build= fragment; throws with a plain reason when it isn't a build. */
export async function decodeBuild(data: string): Promise<SharedBuild> {
  let parsed: unknown;
  try {
    const bytes = await pipe(fromBase64Url(data), new DecompressionStream("deflate-raw"));
    parsed = JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    throw new Error("This link's build is damaged or cut short (was the whole link copied?)");
  }
  const b = parsed as Partial<SharedBuild>;
  if (
    !b ||
    typeof b !== "object" ||
    b.v !== VERSION ||
    !Array.isArray(b.blocks) ||
    b.blocks.length > MAX_BLOCKS ||
    typeof b.scene !== "object"
  ) {
    throw new Error("This link doesn't hold a Havenland build this version can open");
  }
  // Versions are extra: a link with damaged ones still opens, without them.
  const versions = Array.isArray(b.versions)
    ? b.versions
        .filter(
          (x): x is SharedVersion =>
            !!x &&
            typeof x === "object" &&
            typeof x.name === "string" &&
            Array.isArray(x.blocks) &&
            x.blocks.length <= MAX_BLOCKS,
        )
        .slice(0, MAX_SHARED_VERSIONS)
        .map((x) => ({ name: x.name.slice(0, 80), blocks: x.blocks }))
    : [];
  return {
    v: VERSION,
    name: typeof b.name === "string" ? b.name.slice(0, 100) : "Shared build",
    plot: typeof b.plot === "string" ? b.plot : "flat",
    blocks: b.blocks,
    scene: b.scene as SceneSettings,
    ...(b.origin === "land" ? { origin: "land" as const } : {}),
    ...(versions.length ? { versions } : {}),
  };
}

/** The #build= payload in a URL hash, if any. */
export const hashBuild = (hash: string): string | null =>
  /[#&]build=([A-Za-z0-9_-]+)/.exec(hash)?.[1] ?? null;
