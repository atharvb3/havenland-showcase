import { create } from "zustand";

type HeightAt = (x: number, z: number) => number | null;

/**
 * The real land under the 3D view, for panels outside the scene that measure it (earthworks,
 * land edits). Set by the 3D view while real land is loaded; null otherwise (sandbox, scans).
 */
interface GroundStore {
  /** The ground as it stands, with the layout's land edits. */
  heightAt: HeightAt | null;
  /** The ground as the elevation data has it, before any edits; null where it can't be
   * reshaped (Google's 3D tiles). */
  base: HeightAt | null;
  source: string | null;
  /** The land grid's size (n x n points over a square of half-width radius), for analyses. */
  extent: { n: number; radius: number } | null;
  set: (
    heightAt: HeightAt | null,
    source: string | null,
    base?: HeightAt | null,
    extent?: { n: number; radius: number } | null,
  ) => void;
}

export const useGroundStore = create<GroundStore>((set) => ({
  heightAt: null,
  base: null,
  source: null,
  extent: null,
  set: (heightAt, source, base = null, extent = null) => set({ heightAt, source, base, extent }),
}));
