import { create } from "zustand";
import { api, type DataTarget } from "../api/client";
import type { SoilMap } from "../api/types";
import type { SoilTheme } from "../soils/classes";

/**
 * The soil map: SSURGO map units around the chosen site (covering its parcel), shared by the
 * map layer, the soil panel and the 3D view. Loaded on demand, once per site and parcel.
 */
interface SoilStore {
  on: boolean;
  theme: SoilTheme;
  /** What the loaded map is for: the site id (and its parcel), or the picked point. */
  key: string | null;
  result:
    | { status: "loading" }
    | { status: "done"; map: SoilMap }
    | { status: "error"; message: string }
    | null;
  /** The map unit under the pointer, or picked in the panel. */
  focus: string | null;
  toggle: (on?: boolean) => void;
  setTheme: (theme: SoilTheme) => void;
  setFocus: (mukey: string | null) => void;
  load: (target: DataTarget, key: string) => Promise<void>;
  /** Load the map for a site (covering its parcel) or a bare point, once per site and parcel. */
  loadFor: (lat: number, lon: number, siteId?: string, boundary?: unknown) => Promise<void>;
}

export const useSoilStore = create<SoilStore>((set, get) => ({
  on: false,
  theme: "septic",
  key: null,
  result: null,
  focus: null,
  toggle: (on) => set((s) => ({ on: on ?? !s.on })),
  setTheme: (theme) => set({ theme }),
  setFocus: (focus) => set((s) => (s.focus === focus ? s : { focus })),
  loadFor: (lat, lon, siteId, boundary) =>
    get().load(
      { lat, lon, siteId },
      siteId
        ? `${siteId}|${JSON.stringify(boundary ?? null)}`
        : `${lat.toFixed(5)},${lon.toFixed(5)}`,
    ),
  load: async (target, key) => {
    if (get().key === key && get().result?.status !== "error") return;
    set({ key, result: { status: "loading" }, focus: null });
    try {
      const map = await api.soilMap(target);
      if (get().key === key) set({ result: { status: "done", map } });
    } catch (err) {
      if (get().key === key) set({ result: { status: "error", message: errorText(err) } });
    }
  },
}));

function errorText(err: unknown): string {
  const detail = (err as { detail?: unknown }).detail;
  return typeof detail === "string" && detail ? detail : String(err);
}

/** The loaded soil map, if any. */
export function useSoilMap(): SoilMap | null {
  return useSoilStore((s) => (s.result?.status === "done" ? s.result.map : null));
}
