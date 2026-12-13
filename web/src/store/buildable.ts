import { create } from "zustand";
import type { Buildable } from "../terrain/buildable";

/** The last buildable-area map the 3D view worked out (with its grid's half-width), for the
 * lots table to count each lot's buildable ground. Null when the map is off. */
export const useBuildableStore = create<{
  result: (Buildable & { radius: number }) | null;
  set: (r: (Buildable & { radius: number }) | null) => void;
}>((set) => ({ result: null, set: (result) => set({ result }) }));
