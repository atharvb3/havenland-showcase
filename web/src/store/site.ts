import { create } from "zustand";
import { api, type DataTarget } from "../api/client";
import {
  FIELD_NAMES,
  type FieldName,
  type Site,
  type SiteUpdate,
  type SiteFields,
  type Sourced,
  type SplatAsset,
} from "../api/types";

export type FieldValue<K extends FieldName> = SiteFields[K] extends Sourced<infer T> ? T : never;

export type FieldState<T = unknown> =
  | { status: "loading" }
  | { status: "done"; data: Sourced<T> }
  | { status: "error"; message: string };

type Fields = { [K in FieldName]?: FieldState<FieldValue<K>> };

interface SiteStore {
  /** Splat files available in data/splats/. */
  splats: SplatAsset[];
  sites: Site[];
  /** The saved site being viewed, if any. */
  activeSiteId: string | null;
  /** The point the Site Card describes (a map click or a saved site). */
  target: DataTarget | null;
  fields: Fields;

  loadSplats: () => Promise<void>;
  loadSites: () => Promise<void>;
  selectPoint: (lat: number, lon: number) => void;
  selectSite: (id: string) => void;
  saveSite: (name: string) => Promise<Site>;
  updateSite: (id: string, patch: SiteUpdate) => Promise<void>;
  deleteSite: (id: string) => Promise<void>;
  loadFields: (refresh?: boolean) => void;
}

// Data depends only on the point, so saving a pin as a site doesn't discard in-flight answers.
const keyOf = (t: DataTarget | null) => (t ? `${t.lat}|${t.lon}` : "");

/** The open site lives in the URL hash (#site=<id>) so a reload comes back to it. */
function setHashSite(id: string | null) {
  const hash = id ? `#site=${id}` : "";
  if (window.location.hash === hash) return;
  history.replaceState(null, "", `${window.location.pathname}${window.location.search}${hash}`);
}
export const hashSiteId = () => /#site=([\w-]+)/.exec(window.location.hash)?.[1] ?? null;

export const useSiteStore = create<SiteStore>((set, get) => ({
  splats: [],
  sites: [],
  activeSiteId: null,
  target: null,
  fields: {},

  loadSplats: async () => {
    set({ splats: await api.listSplats() });
  },

  loadSites: async () => {
    set({ sites: await api.listSites() });
  },

  selectPoint: (lat, lon) => {
    setHashSite(null);
    set({ activeSiteId: null, target: { lat, lon } });
    get().loadFields();
  },

  selectSite: (id) => {
    const site = get().sites.find((s) => s.id === id);
    if (!site) return;
    setHashSite(id);
    set({ activeSiteId: id, target: { lat: site.lat, lon: site.lon, siteId: id } });
    get().loadFields();
  },

  saveSite: async (name) => {
    const target = get().target;
    if (!target) throw new Error("No point selected");
    const site = await api.createSite({ name, lat: target.lat, lon: target.lon });
    set((s) => ({
      sites: [site, ...s.sites],
      activeSiteId: site.id,
      // Same point, now addressed as a site; the fields already shown stay valid.
      target: { lat: site.lat, lon: site.lon, siteId: site.id },
    }));
    setHashSite(site.id);
    return site;
  },

  updateSite: async (id, patch) => {
    const updated = await api.updateSite(id, patch);
    set((s) => ({ sites: s.sites.map((x) => (x.id === id ? updated : x)) }));
  },

  deleteSite: async (id) => {
    await api.deleteSite(id);
    set((s) => ({
      sites: s.sites.filter((x) => x.id !== id),
      ...(s.activeSiteId === id ? { activeSiteId: null, target: null, fields: {} } : {}),
    }));
    if (hashSiteId() === id) setHashSite(null);
  },

  /** Fetch every field in parallel; each fills in as its source answers. */
  loadFields: (refresh = false) => {
    const target = get().target;
    if (!target) return;
    const key = keyOf(target);
    // Built loosely, then typed: indexing the mapped type per field is too big a union to check.
    const loading = Object.fromEntries(
      FIELD_NAMES.map((f) => [f, { status: "loading" }]),
    ) as Fields;
    set({ fields: loading });

    for (const field of FIELD_NAMES) {
      api
        .field(target, field, refresh)
        .then((data): FieldState => ({ status: "done", data: data as Sourced<unknown> }))
        .catch((err: unknown): FieldState => ({ status: "error", message: String(err) }))
        .then((state) => {
          // Ignore answers for a point the user has already moved away from.
          if (keyOf(get().target) !== key) return;
          set((s) => ({ fields: { ...s.fields, [field]: state } }));
        });
    }
  },
}));

export const useActiveSite = () =>
  useSiteStore((s) => s.sites.find((x) => x.id === s.activeSiteId) ?? null);
