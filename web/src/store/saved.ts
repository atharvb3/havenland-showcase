import { create } from "zustand";
import { api } from "../api/client";

/** The listings I saved (their ids), loaded once a page, for the hearts on cards. */
interface SavedStore {
  ids: Set<string>;
  loaded: boolean;
  load: () => Promise<void>;
  toggle: (id: string) => Promise<void>;
}

export const useSavedStore = create<SavedStore>((set, get) => ({
  ids: new Set(),
  loaded: false,
  load: async () => {
    if (get().loaded) return;
    try {
      set({ ids: new Set(await api.savedListingIds()), loaded: true });
    } catch {
      set({ loaded: true });
    }
  },
  toggle: async (id) => {
    const on = !get().ids.has(id);
    const ids = on ? await api.saveListing(id) : await api.unsaveListing(id);
    set({ ids: new Set(ids) });
  },
}));
