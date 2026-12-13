import { create } from "zustand";
import type { LonLat } from "../parcel/geometry";
import { fitImage, type Fit, type Match } from "../parcel/georef";

/**
 * A plat (or any map image) laid over the map: the image stays in this browser (an object URL,
 * never uploaded), with the matches the person made and the fit they give.
 */
export interface PlatImage {
  url: string;
  name: string;
  width: number;
  height: number;
}

interface PlatStore {
  image: PlatImage | null;
  /** Matches so far; the last may still wait for its map point. */
  matches: { px: [number, number]; at: LonLat | null; corner?: boolean }[];
  opacity: number;
  shown: boolean;
  fit: Fit | null;
  load: (image: PlatImage) => void;
  clear: () => void;
  addPixel: (px: [number, number]) => void;
  /** corner: the click was taken as a corner of the parcel boundary. */
  setMapPoint: (i: number, at: LonLat, corner?: boolean) => void;
  remove: (i: number) => void;
  setOpacity: (v: number) => void;
  setShown: (v: boolean) => void;
}

const refit = (matches: PlatStore["matches"], image: PlatImage | null): Fit | null =>
  image
    ? fitImage(
        matches.filter((m): m is Match => m.at !== null),
        image.width,
        image.height,
      )
    : null;

export const usePlatStore = create<PlatStore>((set, get) => ({
  image: null,
  matches: [],
  opacity: 0.6,
  shown: true,
  fit: null,
  load: (image) => {
    const old = get().image;
    if (old) URL.revokeObjectURL(old.url);
    set({ image, matches: [], fit: null, shown: true });
  },
  clear: () => {
    const old = get().image;
    if (old) URL.revokeObjectURL(old.url);
    set({ image: null, matches: [], fit: null });
  },
  addPixel: (px) => set((s) => ({ matches: [...s.matches, { px, at: null }] })),
  setMapPoint: (i, at, corner = false) =>
    set((s) => {
      const matches = s.matches.map((m, j) => (j === i ? { ...m, at, corner } : m));
      return { matches, fit: refit(matches, s.image) };
    }),
  remove: (i) =>
    set((s) => {
      const matches = s.matches.filter((_, j) => j !== i);
      return { matches, fit: refit(matches, s.image) };
    }),
  setOpacity: (opacity) => set({ opacity }),
  setShown: (shown) => set({ shown }),
}));
