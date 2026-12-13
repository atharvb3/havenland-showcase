import { create } from "zustand";
import { api } from "../api/client";
import type { Block, ExistingBuilding } from "../api/types";
import { toLandFrame } from "../parcel/geometry";

/** One mapped structure as the API sends it ([lon, lat] outline). */
export interface Structure {
  id: string;
  occupancy: string | null;
  use: string | null;
  outbuilding: boolean | null;
  height_m: number | null;
  area_m2: number | null;
  footprint: [number, number][];
  imagery_date: string | null;
  made_by: string | null;
}

export interface Structures {
  lat: number;
  lon: number;
  radius_m: number;
  structures: Structure[];
  source: string;
  retrieved_at: string;
  note: string | null;
}

/** A mapped structure in the land frame: its outline in metres, and its centre. */
export interface MappedStructure extends Structure {
  ring: [number, number][];
  x: number;
  z: number;
}

type Status =
  | { kind: "idle" }
  | { kind: "loading"; key: string }
  | { kind: "done"; key: string; data: Structures; list: MappedStructure[] }
  | { kind: "error"; key: string; message: string };

interface StructureStore {
  status: Status;
  show: boolean;
  selectedId: string | null;
  load: (lat: number, lon: number) => Promise<void>;
  setShow: (show: boolean) => void;
  select: (id: string | null) => void;
}

function centroid(ring: [number, number][]): [number, number] {
  let a = 0;
  let cx = 0;
  let cz = 0;
  for (let i = 0; i < ring.length; i++) {
    const [x1, z1] = ring[i];
    const [x2, z2] = ring[(i + 1) % ring.length];
    const k = x1 * z2 - x2 * z1;
    a += k;
    cx += (x1 + x2) * k;
    cz += (z1 + z2) * k;
  }
  if (Math.abs(a) < 1e-9) return ring[0];
  return [cx / (3 * a), cz / (3 * a)];
}

export function toLand(s: Structure, lat: number, lon: number): MappedStructure {
  const pts = s.footprint.map((p) => toLandFrame(p, lat, lon));
  // GeoJSON rings repeat their first point at the end.
  const last = pts.at(-1)!;
  const ring =
    pts.length > 3 && last[0] === pts[0][0] && last[1] === pts[0][1] ? pts.slice(0, -1) : pts;
  const [x, z] = centroid(ring);
  return { ...s, ring, x, z };
}

export const useStructureStore = create<StructureStore>((set, get) => ({
  status: { kind: "idle" },
  show: true,
  selectedId: null,
  load: async (lat, lon) => {
    const key = `${lat}|${lon}`;
    const now = get().status;
    if (now.kind !== "idle" && now.kind !== "error" && "key" in now && now.key === key) return;
    set({ status: { kind: "loading", key }, selectedId: null });
    try {
      const data = await api.structures(lat, lon);
      if ((get().status as { key?: string }).key !== key) return;
      set({
        status: { kind: "done", key, data, list: data.structures.map((s) => toLand(s, lat, lon)) },
      });
    } catch (err) {
      set({ status: { kind: "error", key, message: String(err) } });
    }
  },
  setShow: (show) => set({ show, selectedId: show ? get().selectedId : null }),
  select: (id) => set({ selectedId: id }),
}));

/** A mapped structure as a layout block: its outline around its centre, storeys unknown. */
export function existingBlock(s: MappedStructure, source: string): Block {
  const existing: ExistingBuilding = {
    structure_id: s.id,
    footprint: s.ring.map(([x, z]) => [
      Math.round((x - s.x) * 100) / 100,
      Math.round((z - s.z) * 100) / 100,
    ]),
    storeys: null,
    added_storeys: 0,
    storey_height: 3,
    demolish: false,
    use: s.use,
    area_m2: s.area_m2,
    height_m: s.height_m,
    source,
  };
  return {
    id: Math.random().toString(36).slice(2, 10),
    type: "existing",
    position: [s.x, 0, s.z],
    rotation_y: 0,
    scale: 1,
    kw: null,
    plan: null,
    existing,
  };
}
