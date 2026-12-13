import { create } from "zustand";
import { api } from "../api/client";
import type { Zoning } from "../api/types";

/** Zoning at the site point, shared by the site card and the layout's zoning checks. */
interface ZoningStore {
  key: string | null;
  result: { status: "loading" } | { status: "done"; zoning: Zoning } | { status: "error" } | null;
  load: (lat: number, lon: number) => Promise<void>;
}

export const useZoningStore = create<ZoningStore>((set, get) => ({
  key: null,
  result: null,
  load: async (lat, lon) => {
    const key = `${lat.toFixed(5)},${lon.toFixed(5)}`;
    if (get().key === key && get().result?.status !== "error") return;
    set({ key, result: { status: "loading" } });
    try {
      const zoning = await api.zoning(lat, lon);
      if (get().key === key) set({ result: { status: "done", zoning } });
    } catch {
      if (get().key === key) set({ result: { status: "error" } });
    }
  },
}));

/** The loaded zoning, if any. */
export function useZoning(): Zoning | null {
  return useZoningStore((s) => (s.result?.status === "done" ? s.result.zoning : null));
}
