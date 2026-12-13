import { create } from "zustand";
import { api } from "../api/client";
import type { AccountSettings, AccountUser } from "../api/types";
import type { ProfileUpdate } from "../api/client";
import { applyTheme } from "../theme";
import { setMetricFirst } from "../report/units";

/**
 * The signed-in person (or nobody) and their settings. Signed out, settings live in this
 * browser; signed in, on the server (api/app/accounts.py), following them between browsers.
 * Saving applies the parts the app reads directly: the theme and the order of units.
 */
const LOCAL = "havenland-settings";
export const DEFAULT_SETTINGS: AccountSettings = {
  units: "us",
  theme: "auto",
  home: null,
  default_state: null,
  household: null,
  scout: null,
  email_updates: false,
  show_examples: true,
};

function readLocal(): AccountSettings {
  try {
    const raw = localStorage.getItem(LOCAL);
    return raw ? { ...DEFAULT_SETTINGS, ...JSON.parse(raw) } : DEFAULT_SETTINGS;
  } catch {
    return DEFAULT_SETTINGS;
  }
}

function apply(s: AccountSettings) {
  applyTheme(s.theme);
  setMetricFirst(s.units === "metric");
}

interface AccountStore {
  user: AccountUser | null;
  loaded: boolean;
  settings: AccountSettings;
  load: () => Promise<void>;
  signIn: (email: string, password: string) => Promise<void>;
  signUp: (b: {
    email: string;
    password: string;
    name: string;
    role: AccountUser["role"];
  }) => Promise<void>;
  signOut: () => Promise<void>;
  saveSettings: (patch: Partial<AccountSettings>) => Promise<void>;
  saveProfile: (b: ProfileUpdate) => Promise<void>;
  /** Check the licence against the state's record again. */
  recheck: () => Promise<void>;
}

const initial = readLocal();
// This browser's settings from the first render; the account's follow when it loads.
if (typeof document !== "undefined") apply(initial);

export const useAccountStore = create<AccountStore>((set, get) => ({
  user: null,
  loaded: false,
  settings: initial,
  load: async () => {
    try {
      const user = await api.me();
      const settings = user ? { ...DEFAULT_SETTINGS, ...user.settings } : readLocal();
      set({ user, settings, loaded: true });
      apply(settings);
    } catch {
      set({ loaded: true });
      apply(get().settings);
    }
  },
  signIn: async (email, password) => {
    const user = await api.login(email, password);
    const settings = { ...DEFAULT_SETTINGS, ...user.settings };
    set({ user, settings });
    apply(settings);
  },
  signUp: async (b) => {
    // The settings made while signed out come along.
    const local = readLocal();
    await api.signup(b);
    const user = await api.putSettings(local);
    set({ user, settings: { ...DEFAULT_SETTINGS, ...user.settings } });
  },
  signOut: async () => {
    await api.logout();
    const settings = readLocal();
    set({ user: null, settings });
    apply(settings);
  },
  saveSettings: async (patch) => {
    const settings = { ...get().settings, ...patch };
    set({ settings });
    apply(settings);
    if (get().user) set({ user: await api.putSettings(settings) });
    else
      try {
        localStorage.setItem(LOCAL, JSON.stringify(settings));
      } catch {
        // Private windows: kept for this visit only.
      }
  },
  saveProfile: async (b) => {
    set({ user: await api.putProfile(b) });
  },
  recheck: async () => {
    set({ user: await api.recheckLicence() });
  },
})); // prettier-ignore
