import { create } from "zustand";
import { api } from "../api/client";
import type { Sandbox } from "../api/types";
import type { SharedBuild } from "../share/build";

const LAST_KEY = "havenland.sandbox";

function remember(id: string | null) {
  try {
    if (id) localStorage.setItem(LAST_KEY, id);
    else localStorage.removeItem(LAST_KEY);
  } catch {
    // Storage can be unavailable (private window); it's only a convenience.
  }
}

function recalled(): string | null {
  try {
    return localStorage.getItem(LAST_KEY);
  } catch {
    return null;
  }
}

interface SandboxStore {
  builds: Sandbox[];
  activeId: string | null;
  loaded: boolean;
  /** Load builds and open the last one used, creating a first build if there are none. */
  open: () => Promise<void>;
  select: (id: string) => void;
  create: (name?: string) => Promise<void>;
  update: (id: string, patch: Partial<Pick<Sandbox, "name" | "plot">>) => Promise<void>;
  remove: (id: string) => Promise<void>;
  /** Open a shared build as a new build of your own (a remix), and make it the active one. */
  importBuild: (shared: SharedBuild, plots: string[]) => Promise<void>;
}

export const useSandboxStore = create<SandboxStore>((set, get) => ({
  builds: [],
  activeId: null,
  loaded: false,

  open: async () => {
    if (get().loaded) return;
    let builds = await api.listSandboxes();
    if (builds.length === 0) builds = [await api.createSandbox({ name: "Sandbox build 1" })];
    const last = recalled();
    const activeId = builds.some((b) => b.id === last) ? last : builds[0].id;
    set({ builds, activeId, loaded: true });
  },

  select: (id) => {
    remember(id);
    set({ activeId: id });
  },

  create: async (name) => {
    const build = await api.createSandbox({
      name: name ?? `Sandbox build ${get().builds.length + 1}`,
    });
    remember(build.id);
    set((s) => ({ builds: [build, ...s.builds], activeId: build.id }));
  },

  update: async (id, patch) => {
    const build = await api.updateSandbox(id, patch);
    set((s) => ({ builds: s.builds.map((b) => (b.id === id ? build : b)) }));
  },

  importBuild: async (shared, plots) => {
    await get().open();
    // A sample-splat plot only travels if this install has the same sample.
    const plot = plots.includes(shared.plot) ? shared.plot : "flat";
    const build = await api.createSandbox({ name: `${shared.name} (remix)`.slice(0, 120), plot });
    const owner = { kind: "sandbox" as const, id: build.id };
    await api.saveLayout(owner, { blocks: shared.blocks, scene: shared.scene });
    // The link's saved versions become the remix's versions, oldest first so the list reads
    // newest at the top as it did for the sender.
    for (const v of [...(shared.versions ?? [])].reverse()) {
      await api.saveVersion(owner, {
        name: v.name,
        layout: { blocks: v.blocks, scene: shared.scene, land_edits: [] },
      });
    }
    remember(build.id);
    set((s) => ({ builds: [build, ...s.builds], activeId: build.id }));
  },

  remove: async (id) => {
    await api.deleteSandbox(id);
    const builds = get().builds.filter((b) => b.id !== id);
    const activeId = get().activeId === id ? (builds[0]?.id ?? null) : get().activeId;
    remember(activeId);
    set({ builds, activeId });
  },
}));

export const useActiveSandbox = () =>
  useSandboxStore((s) => s.builds.find((b) => b.id === s.activeId) ?? null);
