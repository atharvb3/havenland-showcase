import { create } from "zustand";
import { areaM2, MIN_AREA_M2, selfIntersects, type LonLat } from "../parcel/geometry";
import { useSiteStore } from "./site";

/**
 * Drawing a site's parcel boundary on the map: the corners placed so far. While a draft is
 * open the map adds a corner per click; the drawing bar (or clicking the first corner, or
 * Enter) saves it to the site.
 */
interface ParcelDraft {
  siteId: string;
  points: LonLat[];
  saving: boolean;
  error: string | null;
}

interface ParcelStore {
  draft: ParcelDraft | null;
  /** A county parcel found but not yet accepted: drawn on the map, and the map fits it. */
  preview: LonLat[] | null;
  setPreview: (ring: LonLat[] | null) => void;
  /** Waiting for a click on the map (to pick a neighbouring parcel): what gets the point. */
  picking: ((p: LonLat) => void) | null;
  pickOnMap: (fn: ((p: LonLat) => void) | null) => void;
  start: (siteId: string) => void;
  add: (p: LonLat) => void;
  undo: () => void;
  cancel: () => void;
  /** Save the draft as the site's boundary; closes the draft when the API accepts it. */
  save: () => Promise<void>;
}

/** Why a draft can't be saved yet, or null when it can. */
export function draftProblem(points: LonLat[]): string | null {
  if (points.length < 3) return "Place at least 3 corners";
  if (selfIntersects(points)) return "The boundary crosses or touches itself";
  if (areaM2(points) < MIN_AREA_M2) return "The boundary encloses no area";
  return null;
}

export const useParcelStore = create<ParcelStore>((set, get) => ({
  draft: null,
  preview: null,
  setPreview: (ring) => set({ preview: ring }),
  picking: null,
  pickOnMap: (fn) => set({ picking: fn }),
  start: (siteId) => {
    void import("./profile").then((m) => m.useProfileStore.getState().close());
    set({ draft: { siteId, points: [], saving: false, error: null } });
  },
  add: (p) =>
    set((s) =>
      s.draft ? { draft: { ...s.draft, points: [...s.draft.points, p], error: null } } : s,
    ),
  undo: () =>
    set((s) =>
      s.draft ? { draft: { ...s.draft, points: s.draft.points.slice(0, -1), error: null } } : s,
    ),
  cancel: () => set({ draft: null }),
  save: async () => {
    const draft = get().draft;
    if (!draft || draft.saving) return;
    const problem = draftProblem(draft.points);
    if (problem) return set({ draft: { ...draft, error: problem } });
    set({ draft: { ...draft, saving: true, error: null } });
    try {
      await useSiteStore.getState().updateSite(draft.siteId, { boundary: draft.points });
      set({ draft: null });
    } catch (err) {
      set({ draft: { ...draft, saving: false, error: String(err) } });
    }
  },
}));
