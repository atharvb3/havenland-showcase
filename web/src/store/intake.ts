import { create } from "zustand";

/**
 * What the last listing or document read gave, for the forms that use it: the legal
 * description (the deed plotter starts with it) and the listing's link, price and acres (the
 * listing details start with them). Cleared once used.
 */
interface IntakeStore {
  legal: string | null;
  listing: { url: string | null; price: number | null; acres: number | null } | null;
  setLegal: (t: string | null) => void;
  setListing: (l: IntakeStore["listing"]) => void;
}

export const useIntakeStore = create<IntakeStore>((set) => ({
  legal: null,
  listing: null,
  setLegal: (legal) => set({ legal }),
  setListing: (listing) => set({ listing }),
}));
