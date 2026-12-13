import { create } from "zustand";
import { api } from "../api/client";

/** How many messages wait unread, for the header's Messages link; checked every half minute. */
interface UnreadStore {
  unread: number;
  refresh: () => Promise<void>;
}

export const useUnreadStore = create<UnreadStore>((set) => ({
  unread: 0,
  refresh: async () => {
    try {
      set({ unread: (await api.unread()).unread });
    } catch {
      // The API is away: keep the last count.
    }
  },
}));

let timer: ReturnType<typeof setInterval> | null = null;
/** Start checking (once per page); stops when signed out. */
export function watchUnread(signedIn: boolean) {
  if (!signedIn) {
    if (timer) clearInterval(timer);
    timer = null;
    useUnreadStore.setState({ unread: 0 });
    return;
  }
  if (timer) return;
  void useUnreadStore.getState().refresh();
  timer = setInterval(() => void useUnreadStore.getState().refresh(), 30_000);
}
