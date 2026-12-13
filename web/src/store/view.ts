import { create } from "zustand";

/**
 * View-only state of the 3D land view (never saved): the before view, which shows the land
 * as the elevation data has it with the layout hidden, and the measure tool's points.
 */
interface ViewStore {
  before: boolean;
  setBefore: (on: boolean) => void;
  /** Show the layout only up to this phase (null: all of it). */
  phaseLimit: number | null;
  setPhaseLimit: (n: number | null) => void;
  measuring: boolean;
  /** Points clicked on the land, in the land frame (x east, z south), m. */
  points: [number, number][];
  setMeasuring: (on: boolean) => void;
  addPoint: (x: number, z: number) => void;
  undoPoint: () => void;
  clearPoints: () => void;
}

export const useViewStore = create<ViewStore>((set) => ({
  before: false,
  setBefore: (before) => set({ before }),
  phaseLimit: null,
  setPhaseLimit: (phaseLimit) => set({ phaseLimit }),
  measuring: false,
  points: [],
  setMeasuring: (measuring) => set({ measuring, points: [] }),
  addPoint: (x, z) => set((s) => ({ points: [...s.points, [x, z]] })),
  undoPoint: () => set((s) => ({ points: s.points.slice(0, -1) })),
  clearPoints: () => set({ points: [] }),
}));
