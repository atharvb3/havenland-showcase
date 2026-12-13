import { create } from "zustand";
import type { LonLat } from "../parcel/geometry";
import { elevationProfile, type ProfileStats } from "../terrain/profile";
import { useParcelStore } from "./parcel";

/**
 * The map's elevation profile tool: click points along a route (a driveway, a road, a walk),
 * finish, and get its height profile from the open terrain tiles.
 */
export interface Profile {
  pts: { p: LonLat; d: number; h: number }[];
  stats: ProfileStats;
}

interface ProfileStore {
  active: boolean;
  points: LonLat[];
  finished: boolean;
  result:
    | { status: "loading" }
    | { status: "done"; profile: Profile }
    | { status: "error"; message: string }
    | null;
  /** Distance along the profile under the pointer (chart hover), for the map marker. */
  hoverD: number | null;
  start: () => void;
  add: (p: LonLat) => void;
  undo: () => void;
  finish: () => Promise<void>;
  close: () => void;
  hover: (d: number | null) => void;
}

export const useProfileStore = create<ProfileStore>((set, get) => ({
  active: false,
  points: [],
  finished: false,
  result: null,
  hoverD: null,
  start: () => {
    useParcelStore.getState().cancel(); // one drawing tool at a time
    set({ active: true, points: [], finished: false, result: null, hoverD: null });
  },
  add: (p) => set((s) => (s.active && !s.finished ? { points: [...s.points, p] } : s)),
  undo: () => set((s) => (s.finished ? s : { points: s.points.slice(0, -1) })),
  finish: async () => {
    const { points, finished } = get();
    if (finished || points.length < 2) return;
    set({ finished: true, result: { status: "loading" } });
    try {
      const profile = await elevationProfile(points);
      if (get().points === points) set({ result: { status: "done", profile } });
    } catch (err) {
      if (get().points === points) set({ result: { status: "error", message: String(err) } });
    }
  },
  close: () => set({ active: false, points: [], finished: false, result: null, hoverD: null }),
  hover: (d) => set({ hoverD: d }),
}));
