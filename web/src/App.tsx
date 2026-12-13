import { useEffect, useMemo, useState, useSyncExternalStore, type MouseEvent } from "react";
import MapView, { type MapFocus, type MapPin } from "./components/MapView";
import { PlaceSearch } from "./components/PlaceSearch";
import { LayersControl } from "./components/LayersControl";
import { ParcelBar } from "./components/ParcelBar";
import { ProfilePanel } from "./components/ProfilePanel";
import { useProfileStore } from "./store/profile";
import { SoilPanel } from "./components/SoilPanel";
import { useSoilStore } from "./store/soils";
import { useScoutStore } from "./store/scout";
import { ScoutPanel } from "./components/ScoutPanel";
import { ParcelNumberSearch } from "./components/ParcelNumberSearch";
import { IntakePanel } from "./components/IntakePanel";
import { LandForSalePanel } from "./components/LandForSalePanel";
import type { MapParcel } from "./components/mapParcels";
import type { LayerId } from "./components/mapLayers";
import SceneView from "./components/SceneView";
import SiteCard from "./components/SiteCard";
import { SiteActions, SiteList } from "./components/SitePanel";
import { SandboxBar } from "./components/SandboxBar";
import { ThemeToggle } from "./components/ThemeToggle";
import { AccountButton } from "./components/AccountButton";
import { MessagesLink } from "./market/MarketShell";
import { useAccountStore } from "./store/account";
import { api, apiUrl } from "./api/client";
import type { ClientConfig, LayoutOwner, Place } from "./api/types";
import { shortLabel, siteNameFor } from "./search/place";
import type { SplatSource } from "./scene/spark";
import { hashSiteId, useActiveSite, useSiteStore } from "./store/site";
import { confirmLeaveLayout, useLayoutStore } from "./store/layout";
import { useActiveSandbox, useSandboxStore } from "./store/sandbox";
import { decodeBuild, hashBuild } from "./share/build";

type View = "map" | "scene" | "sandbox";
/** What the 3D tab shows: the real land around the site, or the site's splat scan. */
type Scene3D = "land" | "scan";
type LandProvider = "google" | "usgs";

const VIEWS: [View, string][] = [
  ["map", "Map"],
  ["scene", "3D"],
  ["sandbox", "Sandbox"],
];

/** Phones (under Tailwind's md): the soil panel docks into the site sheet, not over the map. */
const PHONE = "(max-width: 767.98px)";
function useIsPhone(): boolean {
  return useSyncExternalStore(
    (cb) => {
      const mq = window.matchMedia(PHONE);
      mq.addEventListener("change", cb);
      return () => mq.removeEventListener("change", cb);
    },
    () => window.matchMedia(PHONE).matches,
  );
}

/** Skip links move focus straight to a target (the URL hash is the app's own: #site=…). */
function skipTo(id: string) {
  return (e: MouseEvent) => {
    e.preventDefault();
    document.getElementById(id)?.focus();
  };
}

/** Whether two points are within `m` metres (an equirectangular approximation). */
function near(a: { lat: number; lon: number }, b: { lat: number; lon: number }, m: number) {
  const dy = (a.lat - b.lat) * 111_320;
  const dx = (a.lon - b.lon) * 111_320 * Math.cos((a.lat * Math.PI) / 180);
  return Math.hypot(dx, dy) <= m;
}

const SKIP =
  "sr-only rounded bg-contour px-3 py-2 text-sm text-white focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:z-[100]";

/** The point in a /app#at=<lat>,<lon> link, or null. */
function hashPoint(): [number, number] | null {
  const m = /#at=(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/.exec(window.location.hash);
  if (!m) return null;
  const lat = Number(m[1]);
  const lon = Number(m[2]);
  return Math.abs(lat) <= 90 && Math.abs(lon) <= 180 ? [lat, lon] : null;
}

export default function App() {
  const [view, setView] = useState<View>("map");
  const [notice, setNotice] = useState<string | null>(null);
  // A link to a point (a listing's "Open this land in Havenland"): /app#at=<lat>,<lon>.
  const [focus, setFocus] = useState<MapFocus | null>(() => {
    const at = hashPoint();
    return at ? { key: 1, lat: at[0], lon: at[1], zoom: 15 } : null;
  });
  // Phones: how much of the screen the site panel takes, under the map.
  const [sheet, setSheet] = useState<"min" | "peek" | "full">("peek");
  const [mapLayers, setMapLayers] = useState<Record<LayerId, boolean>>({
    satellite: false,
    terrain: false,
    hillshade: false,
    flood: false,
    wildfire: false,
  });
  const target = useSiteStore((s) => s.target);
  const sites = useSiteStore((s) => s.sites);
  const splats = useSiteStore((s) => s.splats);
  const selectPoint = useSiteStore((s) => s.selectPoint);
  const selectSite = useSiteStore((s) => s.selectSite);
  const updateSite = useSiteStore((s) => s.updateSite);
  const site = useActiveSite();
  // The place last picked in search, so its pin's card can carry the address (and say when the
  // result isn't the exact address searched for).
  const [picked, setPicked] = useState<{
    lat: number;
    lon: number;
    name: string | null;
    approximate: boolean;
    found: string;
    query: string;
  } | null>(null);
  const pickedHere =
    picked && target && !target.siteId && picked.lat === target.lat && picked.lon === target.lon
      ? picked
      : null;
  // A pin moved a short way from the search result (onto the land itself) keeps its name.
  const pickedNear =
    picked && target && !target.siteId && near(picked, target, 2000) ? picked : null;
  const soilsOn = useSoilStore((s) => s.on);
  const scoutOpen = useScoutStore((s) => s.open);
  // The map opens where the person asked (Settings / the account menu), once, when their
  // settings have loaded, unless a site is being opened.
  useEffect(() => {
    let done = false;
    return useAccountStore.subscribe((st) => {
      if (done || !st.loaded) return;
      done = true;
      const home = st.settings.home;
      if (home && !/(site|at)=/.test(window.location.hash))
        setFocus((f) => ({ key: (f?.key ?? 0) + 1, lat: home[0], lon: home[1], zoom: home[2] }));
    });
  }, []);
  // …and its site card.
  useEffect(() => {
    const at = hashPoint();
    if (at) selectPoint(at[0], at[1]);
  }, [selectPoint]);
  const [saleOpen, setSaleOpen] = useState(false);
  const sandbox = useActiveSandbox();
  const phone = useIsPhone();

  // Without a saved site, the 3D view can still show any splat (or a local file) ad hoc.
  const [adHocUrl, setAdHocUrl] = useState<string | null>(null);
  const [localFile, setLocalFile] = useState<File | null>(null);
  const [scene3d, setScene3d] = useState<Scene3D>("land");
  const [google3d, setGoogle3d] = useState<ClientConfig["google_3d"] | null>(null);
  const [provider, setProvider] = useState<LandProvider>("usgs");

  // Google 3D Tiles only when a key is configured (billed past Google's free tier) and this
  // month's session cap isn't used up; the API counts each session.
  useEffect(() => {
    api
      .config()
      .then((c) => {
        setGoogle3d(c.google_3d.enabled ? c.google_3d : null);
        if (c.google_3d.enabled && c.google_3d.used_this_month < c.google_3d.monthly_cap)
          setProvider("google");
      })
      .catch(() => setGoogle3d(null));
  }, []);

  // Closing the tab or reloading with an unsaved layout: the browser asks first.
  useEffect(() => {
    const onUnload = (e: BeforeUnloadEvent) => {
      if (!useLayoutStore.getState().dirty) return;
      e.preventDefault();
      // Older browsers show the prompt only when returnValue is set.
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", onUnload);
    return () => window.removeEventListener("beforeunload", onUnload);
  }, []);

  useEffect(() => {
    const { loadSites, loadSplats } = useSiteStore.getState();
    loadSplats();
    loadSites().then(() => {
      // Reopen the site named in the URL (#site=<id>) after a reload.
      const id = hashSiteId();
      if (id) useSiteStore.getState().selectSite(id);
    });
    // Another #site=<id> typed or linked in this tab: switch to that site.
    const onHash = () => {
      const id = hashSiteId();
      const store = useSiteStore.getState();
      if (!id || id === store.activeSiteId) return;
      if (!confirmLeaveLayout()) {
        // Stay on the open site: put its id back in the address.
        if (store.activeSiteId)
          history.replaceState(
            null,
            "",
            `${window.location.pathname}${window.location.search}#site=${store.activeSiteId}`,
          );
        return;
      }
      if (store.sites.some((x) => x.id === id)) store.selectSite(id);
      else void store.loadSites().then(() => useSiteStore.getState().selectSite(id));
    };
    window.addEventListener("hashchange", onHash);
    // A shared build (#build=…): open it as a remix in the sandbox.
    const shared = hashBuild(window.location.hash);
    if (shared) {
      history.replaceState(null, "", window.location.pathname);
      decodeBuild(shared)
        .then(async (build) => {
          const plots = (await api.listSplats()).map((s) => s.url);
          await useSandboxStore.getState().importBuild(build, plots);
          setView("sandbox");
          const n = build.versions?.length ?? 0;
          const withVersions = n
            ? ` It came with ${n} saved version${n === 1 ? "" : "s"}, under Versions.`
            : "";
          if (build.origin === "land")
            setNotice(
              `Opened a shared land layout as a sandbox remix: its buildings only, recentred on the flat plot. The land, parcel, location and site data didn't come with it, so nothing here is about that site.${withVersions}`,
            );
          else if (withVersions) setNotice(`Opened the shared build as a remix.${withVersions}`);
        })
        .catch((err: unknown) =>
          setNotice(
            `Couldn't open the shared build: ${err instanceof Error ? err.message : String(err)}`,
          ),
        );
    }
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  // The 3D tab shows real land for any picked point; a splat scan needs a scan to show.
  const showLand = view === "scene" && scene3d === "land" && !!target && !localFile;

  // The open layout follows the view: the sandbox build in Sandbox; on a site, its land layout
  // (metres on the real ground) or its scan layout (splat units), depending on what's shown.
  const owner: LayoutOwner | null =
    view === "sandbox"
      ? sandbox
        ? { kind: "sandbox", id: sandbox.id }
        : null
      : site
        ? { kind: "site", id: site.id, frame: showLand ? "land" : "scan" }
        : null;
  const ownerKey = owner ? JSON.stringify(owner) : "";
  useEffect(() => {
    useLayoutStore.getState().load(ownerKey ? (JSON.parse(ownerKey) as LayoutOwner) : null);
  }, [ownerKey]);

  const switchScene3d = (next: Scene3D) => {
    if (next === scene3d) return;
    if (!confirmLeaveLayout()) return;
    setScene3d(next);
  };

  const switchView = (next: View) => {
    if (next === view) return;
    if (!confirmLeaveLayout()) return;
    if (next === "sandbox") useSandboxStore.getState().open();
    setView(next);
  };

  const splatUrl = site ? (site.splat_url ?? null) : (adHocUrl ?? splats[0]?.url ?? null);
  const source: SplatSource | null = useMemo(
    () => (localFile ? { file: localFile } : splatUrl ? { url: apiUrl(splatUrl) } : null),
    [localFile, splatUrl],
  );

  const plot = sandbox?.plot ?? "flat";
  const sandboxSource: SplatSource | null = useMemo(
    () => (plot === "flat" ? null : { url: apiUrl(plot) }),
    [plot],
  );

  const pins: MapPin[] = useMemo(
    () => sites.map((s) => ({ id: s.id, lat: s.lat, lon: s.lon, label: s.name })),
    [sites],
  );
  const parcels: MapParcel[] = useMemo(
    () =>
      sites.flatMap((s) =>
        s.boundary ? [{ id: s.id, ring: s.boundary, active: s.id === site?.id }] : [],
      ),
    [sites, site?.id],
  );

  const open3D = () => {
    setLocalFile(null);
    switchView("scene");
  };

  return (
    <div className="flex h-full flex-col">
      {view === "map" && (
        <>
          <a href="#place-search" onClick={skipTo("place-search")} className={SKIP}>
            Skip to place search
          </a>
          <a href="#site-panel" onClick={skipTo("site-panel")} className={SKIP}>
            Skip to the site panel
          </a>
        </>
      )}
      <header className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-rule bg-sheet px-4 py-2">
        <h1 className="font-serif text-xl">
          <a href="/" title="About Havenland">
            Havenland
          </a>
        </h1>
        <span className="hidden text-xs tracking-widest text-muted uppercase lg:inline">
          Site Lens · v0
        </span>
        <nav
          className="ml-2 flex overflow-hidden rounded border border-rule text-sm"
          aria-label="View"
        >
          {VIEWS.map(([v, label]) => (
            <button
              key={v}
              type="button"
              onClick={() => switchView(v)}
              aria-pressed={view === v}
              className={`px-3 py-1 pointer-coarse:min-h-11 pointer-coarse:px-4 ${view === v ? "bg-contour text-on-contour forced-colors:underline forced-colors:decoration-2 forced-colors:underline-offset-4" : "bg-card hover:bg-paper"}`}
            >
              {label}
            </button>
          ))}
        </nav>
        {view === "scene" && (
          <div className="ml-auto flex min-w-0 items-center gap-2 text-sm">
            <span className="truncate text-muted">
              {site ? site.name : target ? "Dropped pin" : "No site selected"}
              {localFile && " · local file (not saved)"}
            </span>
            <div className="flex overflow-hidden rounded border border-rule">
              {(
                [
                  ["land", "Real land"],
                  ["scan", "Scan"],
                ] as const
              ).map(([v, label]) => (
                <button
                  key={v}
                  type="button"
                  onClick={() => switchScene3d(v)}
                  aria-pressed={scene3d === v}
                  className={`px-2.5 py-1 pointer-coarse:min-h-11 ${scene3d === v ? "bg-contour text-on-contour" : "bg-card hover:bg-paper"}`}
                >
                  {label}
                </button>
              ))}
            </div>
            {scene3d === "land" && google3d && (
              <select
                className="rounded border border-rule bg-card px-2 py-1"
                value={provider}
                onChange={(e) => setProvider(e.target.value as LandProvider)}
                aria-label="Land source"
              >
                <option value="google">
                  Google 3D ({google3d.used_this_month}/{google3d.monthly_cap} this month)
                </option>
                <option value="usgs">USGS aerial (free)</option>
              </select>
            )}
            {scene3d === "scan" && (
              <>
                <select
                  className="max-w-56 rounded border border-rule bg-card px-2 py-1"
                  value={localFile ? "" : (splatUrl ?? "")}
                  onChange={(e) => {
                    const url = e.target.value || null;
                    setLocalFile(null);
                    if (site) updateSite(site.id, { splat_url: url });
                    else setAdHocUrl(url);
                  }}
                >
                  <option value="">— no splat —</option>
                  {splats.map((s) => (
                    <option key={s.name} value={s.url}>
                      {s.name} ({(s.size_bytes / 1e6).toFixed(1)} MB)
                    </option>
                  ))}
                </select>
                <label className="cursor-pointer rounded border border-rule bg-card px-2 py-1">
                  Open local file…
                  <input
                    type="file"
                    accept=".spz,.ply,.splat,.ksplat,.sog,.zip"
                    className="hidden"
                    onChange={(e) => setLocalFile(e.target.files?.[0] ?? null)}
                  />
                </label>
              </>
            )}
          </div>
        )}
        {view === "sandbox" && <SandboxBar />}
        <a
          href="/listings"
          className={`hidden text-sm hover:underline md:inline ${view === "map" ? "ml-auto" : ""}`}
        >
          Listings
        </a>
        <a href="/directory" className="hidden text-sm hover:underline md:inline">
          Directory
        </a>
        <a href="/projects" className="hidden text-sm hover:underline md:inline">
          Projects
        </a>
        <MessagesLink />
        <ThemeToggle />
        <AccountButton />
      </header>

      <main className="relative min-h-0 flex-1">
        {notice && (
          <div className="absolute top-3 left-1/2 z-50 flex max-w-lg -translate-x-1/2 items-start gap-3 rounded-lg border border-rule bg-card px-3 py-2 text-sm shadow-lg">
            <span>{notice}</span>
            <button
              type="button"
              onClick={() => setNotice(null)}
              className="text-muted"
              aria-label="Dismiss"
            >
              ✕
            </button>
          </div>
        )}
        <div
          className={`absolute inset-0 ${view === "map" ? "flex flex-col md:flex-row" : "hidden"}`}
        >
          <div
            className={`relative min-h-0 min-w-0 flex-1 ${sheet === "full" ? "max-md:hidden" : ""}`}
          >
            {/* Search comes before the map in the DOM so it's early in the tab order. */}
            <div className="absolute top-3 left-3 z-10">
              <PlaceSearch
                onFly={(p) =>
                  setFocus((f) => ({
                    key: (f?.key ?? 0) + 1,
                    lat: p.lat,
                    lon: p.lon,
                    bbox: p.bbox,
                  }))
                }
                onPick={(p: Place, query: string) => {
                  setPicked({
                    lat: p.lat,
                    lon: p.lon,
                    name: siteNameFor(p, query),
                    approximate: p.match === "approximate",
                    found: shortLabel(p),
                    query,
                  });
                  if (confirmLeaveLayout()) selectPoint(p.lat, p.lon);
                }}
              />
              <ParcelNumberSearch
                onFound={(lat, lon, record) => {
                  setFocus((f) => {
                    const lons = record.ring.map((q) => q[0]);
                    const lats = record.ring.map((q) => q[1]);
                    return {
                      key: (f?.key ?? 0) + 1,
                      lat,
                      lon,
                      bbox: [
                        Math.min(...lons),
                        Math.min(...lats),
                        Math.max(...lons),
                        Math.max(...lats),
                      ],
                    };
                  });
                  if (confirmLeaveLayout()) selectPoint(lat, lon);
                }}
              />
              <IntakePanel
                onFound={(lat, lon, record) => {
                  setFocus((f) => {
                    const lons = record.ring.map((q) => q[0]);
                    const lats = record.ring.map((q) => q[1]);
                    return {
                      key: (f?.key ?? 0) + 1,
                      lat,
                      lon,
                      bbox: [
                        Math.min(...lons),
                        Math.min(...lats),
                        Math.max(...lons),
                        Math.max(...lats),
                      ],
                    };
                  });
                  if (confirmLeaveLayout()) selectPoint(lat, lon);
                }}
                onPlace={(lat, lon, name) => {
                  setFocus((f) => ({ key: (f?.key ?? 0) + 1, lat, lon }));
                  setPicked({ lat, lon, name, approximate: false, found: name, query: name });
                  if (confirmLeaveLayout()) selectPoint(lat, lon);
                }}
              />
            </div>
            <MapView
              visible={view === "map"}
              target={target}
              pins={pins}
              onPick={(lat: number, lon: number) => {
                if (confirmLeaveLayout()) selectPoint(lat, lon);
              }}
              onPinClick={selectSite}
              focus={focus}
              layers={mapLayers}
              parcels={parcels}
              fitTo={site?.boundary ? { key: site.id, ring: site.boundary } : null}
            />
            <div className="absolute top-16 left-1/2 z-20 -translate-x-1/2">
              <ParcelBar />
            </div>
            <div className="absolute bottom-10 left-3 z-10 flex flex-col items-start gap-2">
              <button
                type="button"
                onClick={() => {
                  setSaleOpen((v) => !v);
                  useScoutStore.getState().toggle(false);
                }}
                aria-pressed={saleOpen}
                className={`rounded-xl border border-rule px-3 py-2 text-sm shadow-md backdrop-blur pointer-coarse:min-h-11 ${
                  saleOpen ? "bg-contour text-on-contour" : "bg-card/95 hover:bg-card"
                }`}
                title="Public land for sale: Arkansas state land, BLM sales, official sale pages"
              >
                Land for sale
              </button>
              <button
                type="button"
                onClick={() => {
                  setSaleOpen(false);
                  useScoutStore.getState().toggle();
                }}
                aria-pressed={scoutOpen}
                className={`rounded-xl border border-rule px-3 py-2 text-sm shadow-md backdrop-blur pointer-coarse:min-h-11 ${
                  scoutOpen ? "bg-contour text-on-contour" : "bg-card/95 hover:bg-card"
                }`}
                title="Find where land that suits you lies across the area on the map"
              >
                Land scout
              </button>
              <button
                type="button"
                onClick={() => useProfileStore.getState().start()}
                className="rounded-xl border border-rule bg-card/95 px-3 py-2 text-sm shadow-md backdrop-blur hover:bg-card pointer-coarse:min-h-11"
                title="Click a route on the map to see its heights, climb and steepest grade"
              >
                Elevation profile
              </button>
              <button
                type="button"
                onClick={() => useSoilStore.getState().toggle()}
                aria-pressed={soilsOn}
                disabled={!target}
                className={`rounded-xl border border-rule px-3 py-2 text-sm shadow-md backdrop-blur disabled:opacity-50 pointer-coarse:min-h-11 ${
                  soilsOn ? "bg-contour text-on-contour" : "bg-card/95 hover:bg-card"
                }`}
                title={
                  target
                    ? "USDA soil survey map units around the site, rated for septic, a house, a road and solar"
                    : "Pick a point or a site first"
                }
              >
                Soil map
              </button>
              <LayersControl on={mapLayers} onChange={setMapLayers} />
            </div>
            <div className="absolute top-16 left-1/2 z-20 -translate-x-1/2">
              <ProfilePanel />
            </div>
            {saleOpen && (
              <div className="absolute top-16 bottom-24 left-3 z-20 flex flex-col">
                <LandForSalePanel
                  onClose={() => setSaleOpen(false)}
                  onFound={(lat, lon, record) => {
                    const lons = record.ring.map((q) => q[0]);
                    const lats = record.ring.map((q) => q[1]);
                    setFocus((f) => ({
                      key: (f?.key ?? 0) + 1,
                      lat,
                      lon,
                      bbox: [
                        Math.min(...lons),
                        Math.min(...lats),
                        Math.max(...lons),
                        Math.max(...lats),
                      ],
                    }));
                    if (confirmLeaveLayout()) selectPoint(lat, lon);
                  }}
                />
              </div>
            )}
            {scoutOpen && (
              <div className="absolute top-16 bottom-24 left-3 z-20 flex flex-col">
                <ScoutPanel
                  onLook={(lat, lon) => {
                    if (confirmLeaveLayout()) selectPoint(lat, lon);
                  }}
                />
              </div>
            )}
            {soilsOn && target && !phone && (
              <div className="pointer-events-none absolute top-3 right-12 bottom-10 z-10 flex flex-col items-end">
                <SoilPanel
                  lat={target.lat}
                  lon={target.lon}
                  siteId={site?.id}
                  boundary={site?.boundary}
                />
              </div>
            )}
          </div>
          <aside
            id="site-panel"
            tabIndex={-1}
            aria-label="Site panel"
            className={`shrink-0 outline-none overflow-y-auto border-rule bg-sheet max-md:border-t md:w-[380px] md:border-l ${
              sheet === "full"
                ? "max-md:flex-1"
                : sheet === "peek"
                  ? "max-md:h-[45%]"
                  : "max-md:h-11"
            }`}
          >
            {/* Phones: the site panel is a sheet under the map, from a handle to full height. */}
            <div className="sticky top-0 z-10 flex items-center justify-between border-b border-rule bg-sheet px-4 py-2 md:hidden">
              <span className="truncate font-serif text-base">{site?.name ?? "Site details"}</span>
              <div className="flex gap-1 text-sm">
                {sheet !== "full" && (
                  <button
                    type="button"
                    onClick={() => setSheet(sheet === "min" ? "peek" : "full")}
                    className="rounded border border-rule bg-card px-2.5 py-0.5 pointer-coarse:min-h-11 pointer-coarse:min-w-11"
                    aria-label="Show more of the site panel"
                  >
                    {"▲︎"}
                  </button>
                )}
                {sheet !== "min" && (
                  <button
                    type="button"
                    onClick={() => setSheet(sheet === "full" ? "peek" : "min")}
                    className="rounded border border-rule bg-card px-2.5 py-0.5 pointer-coarse:min-h-11 pointer-coarse:min-w-11"
                    aria-label="Show more of the map"
                  >
                    {"▼︎"}
                  </button>
                )}
              </div>
            </div>
            {/* Phones: the soil map's panel sits in the sheet so the map and its controls stay clear. */}
            {soilsOn && target && phone && (
              <div className="border-b border-rule p-3">
                <SoilPanel
                  lat={target.lat}
                  lon={target.lon}
                  siteId={site?.id}
                  boundary={site?.boundary}
                  docked
                />
              </div>
            )}
            <SiteList />
            <SiteCard
              title={site?.name ?? pickedHere?.name ?? undefined}
              banner={
                !site && pickedHere?.approximate ? (
                  <p className="rounded border border-brass/40 bg-brass-soft/60 px-2.5 py-1.5 text-xs leading-snug">
                    <span className="font-medium text-brass">
                      Approximate: not this exact address.
                    </span>{" "}
                    The search found <span className="font-medium">{pickedHere.found}</span>, not “
                    {pickedHere.query}”. Move the pin onto the land (click the map) before you rely
                    on this card.
                  </p>
                ) : null
              }
              actions={
                <SiteActions
                  key={target ? `${target.lat},${target.lon}` : "none"}
                  onOpen3D={open3D}
                  suggestedName={pickedNear?.name}
                />
              }
            />
          </aside>
        </div>
        {view === "scene" && (
          <div className="absolute inset-0">
            {showLand ? (
              <SceneView
                key={`land-${provider}`}
                source={null}
                editable={!!site}
                land={{ lat: target.lat, lon: target.lon, provider }}
                boundary={site?.boundary}
                siteId={site?.id}
                readOnlyHint="Save this point as a site (Map tab) to lay out buildings on it."
              />
            ) : (
              <SceneView key="scan" source={source} editable={!!site && !localFile} />
            )}
          </div>
        )}
        {view === "sandbox" && (
          <div className="absolute inset-0">
            <SceneView
              key="sandbox"
              source={sandboxSource}
              flatGround={plot === "flat"}
              editable={!!sandbox}
              readOnlyHint="Loading your sandbox build…"
            />
          </div>
        )}
      </main>
    </div>
  );
}
