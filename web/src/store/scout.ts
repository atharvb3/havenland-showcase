import { create } from "zustand";
import { api } from "../api/client";
import type { Scout } from "../api/types";
import { DEFAULT_CRITERIA, scoreScout, type Criteria, type ScoutResult } from "../scout/score";

/**
 * Land scout: the panel's open state, the area scouted and its layers, the buyer's criteria,
 * and the cells scored against them (re-scored in the browser as the criteria move; the map
 * overlay follows `scored`).
 */
interface ScoutStore {
  open: boolean;
  criteria: Criteria;
  result:
    | { status: "loading"; box: Scout["box"] }
    | { status: "done"; scout: Scout }
    | { status: "error"; message: string }
    | null;
  scored: ScoutResult | null;
  toggle: (open?: boolean) => void;
  setCriteria: (c: Partial<Criteria>) => void;
  run: (box: Scout["box"]) => Promise<void>;
  clear: () => void;
}

export const useScoutStore = create<ScoutStore>((set, get) => ({
  open: false,
  criteria: DEFAULT_CRITERIA,
  result: null,
  scored: null,
  toggle: (open) => set((s) => ({ open: open ?? !s.open })),
  setCriteria: (c) => {
    const criteria = { ...get().criteria, ...c };
    const r = get().result;
    set({ criteria, scored: r?.status === "done" ? scoreScout(r.scout, criteria) : null });
  },
  run: async (box) => {
    set({ result: { status: "loading", box }, scored: null });
    try {
      const scout = await api.scout(box);
      const now = get().result;
      if (now?.status !== "loading" || now.box !== box) return; // a newer run took over
      set({ result: { status: "done", scout }, scored: scoreScout(scout, get().criteria) });
    } catch (err) {
      const detail = (err as { detail?: unknown }).detail;
      set({
        result: {
          status: "error",
          message: typeof detail === "string" && detail ? detail : String(err),
        },
      });
    }
  },
  clear: () => set({ result: null, scored: null }),
}));
