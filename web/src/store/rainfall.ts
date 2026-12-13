import { useEffect } from "react";
import { create } from "zustand";
import { api } from "../api/client";
import type { Rainfall } from "../api/types";

/**
 * NOAA Atlas 14 design storms for the site on screen, read once and shared by the panels that
 * size for them (stormwater, culverts), with the design storm the person picked.
 */
interface RainfallStore {
  at: string | null;
  rain: Rainfall | "error" | null;
  /** The design storm's average recurrence interval, years. */
  ari: number;
  setAri: (ari: number) => void;
  load: (lat: number, lon: number) => void;
}

export const DESIGN_STORMS = [2, 10, 25, 100];

export const useRainfallStore = create<RainfallStore>((set, get) => ({
  at: null,
  rain: null,
  ari: 10,
  setAri: (ari) => set({ ari }),
  load: (lat, lon) => {
    const at = `${lat},${lon}`;
    if (get().at === at) return;
    set({ at, rain: null });
    api
      .rainfall(lat, lon)
      .then((rain) => get().at === at && set({ rain }))
      .catch(() => get().at === at && set({ rain: "error" }));
  },
}));

/** The design storms at a point, fetched when it's first needed: null while loading. */
export function useRainfall(lat: number | undefined, lon: number | undefined, on = true) {
  const load = useRainfallStore((s) => s.load);
  const at = useRainfallStore((s) => s.at);
  const rain = useRainfallStore((s) => s.rain);
  useEffect(() => {
    if (on && lat !== undefined && lon !== undefined) load(lat, lon);
  }, [on, lat, lon, load]);
  return at === `${lat},${lon}` ? rain : null;
}
