import { useEffect, useRef } from "react";
import { onThemeChange, themeIsDark } from "../theme";
import {
  Map as MapLibre,
  Marker,
  NavigationControl,
  ScaleControl,
  setWorkerUrl,
} from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
// MapLibre finds its worker relative to its own module, which Vite's bundling moves; hand it
// a Vite-built worker URL instead.
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url";
import { addLayers, setLayers, type LayerId } from "./mapLayers";
import { addParcelLayers, setDraft, setParcels, setPreview, type MapParcel } from "./mapParcels";
import { useParcelStore } from "../store/parcel";
import { usePlatStore } from "../store/plat";
import { drawPlat } from "./mapPlat";
import { useProfileStore } from "../store/profile";
import { addProfileLayers, setProfile } from "./mapProfile";
import { addSoilLayers, setSoils, SOIL_FILL } from "./mapSoils";
import { useSoilStore } from "../store/soils";
import { useScoutStore } from "../store/scout";
import { addScoutLayers, setScout } from "./mapScout";
import { setMapHandle } from "./mapHandle";
import type { LonLat } from "../parcel/geometry";

setWorkerUrl(workerUrl);

// Free OSM-based vector basemap; the style carries its own attribution.
// OpenFreeMap basemaps (free, no key): a light and a dark style, following the theme.
const STYLE = "https://tiles.openfreemap.org/styles/liberty";
const DARK_STYLE = "https://tiles.openfreemap.org/styles/dark";
const styleFor = (dark: boolean) => (dark ? DARK_STYLE : STYLE);
// Opens on the pilot regions: Arizona up through Idaho and Montana, east to the Ozarks.
const START = { center: [-104, 40] as [number, number], zoom: 3.6 };

export interface MapPin {
  id: string;
  lat: number;
  lon: number;
  label: string;
}

interface Props {
  /** The map is kept mounted while hidden; it needs a resize when shown again. */
  visible?: boolean;
  target: { lat: number; lon: number; siteId?: string } | null;
  pins?: MapPin[];
  onPick: (lat: number, lon: number) => void;
  onPinClick?: (id: string) => void;
  /** Somewhere to fly to (a place search result); `key` changes for each new request. */
  focus?: MapFocus | null;
  /** Optional layers switched on (satellite, flood zones, wildfire). */
  layers?: Record<LayerId, boolean>;
  /** Saved parcel boundaries; the active site's is highlighted. */
  parcels?: MapParcel[];
  /** The open site's boundary: the map zooms to it when the site opens. */
  fitTo?: { key: string; ring: [number, number][] } | null;
}

export interface MapFocus {
  key: number;
  lat: number;
  lon: number;
  bbox?: number[] | null; // [west, south, east, north]
  /** Zoom to fly to without a bbox (default 15). */
  zoom?: number;
}

export default function MapView({
  visible = true,
  target,
  pins = [],
  onPick,
  onPinClick,
  focus,
  layers,
  parcels = [],
  fitTo = null,
}: Props) {
  const fitRef = useRef(fitTo);
  const layersRef = useRef(layers);
  const parcelsRef = useRef(parcels);
  const hoverRef = useRef<LonLat | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MapLibre | null>(null);
  const targetMarker = useRef<Marker | null>(null);
  const pinMarkers = useRef<Marker[]>([]);
  const onPickRef = useRef(onPick);
  const onPinClickRef = useRef(onPinClick);
  useEffect(() => {
    onPickRef.current = onPick;
    onPinClickRef.current = onPinClick;
    fitRef.current = fitTo;
  });

  useEffect(() => {
    const map = new MapLibre({
      container: containerRef.current!,
      style: styleFor(themeIsDark()),
      ...START,
      attributionControl: { compact: true },
      maxPitch: 80, // for the 3D terrain layer
    });
    map.addControl(new NavigationControl({ visualizePitch: true }), "top-right");
    map.addControl(new ScaleControl({ unit: "imperial" }), "bottom-left");
    map.on("click", (e) => {
      const profile = useProfileStore.getState();
      if (profile.active) {
        if (!profile.finished) profile.add([e.lngLat.lng, e.lngLat.lat]);
        return;
      }
      const parcel = useParcelStore.getState();
      if (parcel.picking) {
        const pick = parcel.picking;
        parcel.pickOnMap(null);
        return pick([e.lngLat.lng, e.lngLat.lat]);
      }
      if (!parcel.draft) return onPickRef.current(e.lngLat.lat, e.lngLat.lng);
      // Drawing a boundary: each click is a corner; clicking the first corner closes it.
      const first = parcel.draft.points[0];
      if (first && parcel.draft.points.length >= 3) {
        const p = map.project(first);
        if (Math.hypot(p.x - e.point.x, p.y - e.point.y) < 12) return void parcel.save();
      }
      parcel.add([e.lngLat.lng, e.lngLat.lat]);
    });
    map.on("dblclick", (e) => {
      const profile = useProfileStore.getState();
      if (!profile.active || profile.finished) return;
      e.preventDefault();
      // The double-click's two clicks already added this point twice; keep one.
      useProfileStore.setState({ points: dedupeTail(profile.points) });
      void useProfileStore.getState().finish();
    });
    map.on("mousemove", (e) => {
      const soils = useSoilStore.getState();
      if (soils.on && map.getLayer(SOIL_FILL)) {
        const hit = map.queryRenderedFeatures(e.point, { layers: [SOIL_FILL] })[0];
        soils.setFocus((hit?.properties?.mukey as string | undefined) ?? null);
      }
      const profile = useProfileStore.getState();
      if (profile.active && !profile.finished) {
        hoverRef.current = [e.lngLat.lng, e.lngLat.lat];
        setProfile(map, profile.points, hoverRef.current, null);
        return;
      }
      if (!useParcelStore.getState().draft) return;
      hoverRef.current = [e.lngLat.lng, e.lngLat.lat];
      setDraft(map, useParcelStore.getState().draft?.points ?? null, hoverRef.current);
    });
    map.getCanvas().style.cursor = "crosshair";
    // "style.load" fires on the first style and on every swap (a theme change), so the app's
    // own layers are added back each time.
    map.on("style.load", () => {
      addLayers(map);
      if (layersRef.current) setLayers(map, layersRef.current);
      addScoutLayers(map);
      drawScout();
      addSoilLayers(map);
      drawSoils();
      addParcelLayers(map);
      setParcels(map, parcelsRef.current);
      drawPlat(map);
      addProfileLayers(map);
      const profile = useProfileStore.getState();
      setProfile(map, profile.active ? profile.points : null, null, null);
    });
    let dark = themeIsDark();
    const stopTheme = onThemeChange((isDark) => {
      if (isDark === dark) return;
      dark = isDark;
      map.setStyle(styleFor(isDark));
    });
    // No double-click zoom while either tool is taking clicks (a double-click finishes a route).
    const syncDoubleClick = () => {
      const profile = useProfileStore.getState();
      const drawing = !!useParcelStore.getState().draft || (profile.active && !profile.finished);
      if (drawing) map.doubleClickZoom.disable();
      else map.doubleClickZoom.enable();
    };
    // The soil map follows its store: shown, coloured by theme, the focused unit lit.
    const drawSoils = () => {
      const s = useSoilStore.getState();
      const soils = s.on && s.result?.status === "done" ? s.result.map : null;
      setSoils(map, soils, s.theme, s.focus);
    };
    // The land scout's cells follow their store: shown while the panel is open.
    const drawScout = () => {
      const s = useScoutStore.getState();
      const done = s.open && s.result?.status === "done" ? s.result.scout : null;
      setScout(map, done, done ? s.scored : null);
    };
    const unsubscribeScout = useScoutStore.subscribe((s, prev) => {
      if (s.open === prev.open && s.result === prev.result && s.scored === prev.scored) return;
      if (map.getSource("hl-scout")) drawScout();
    });
    const unsubscribeSoils = useSoilStore.subscribe((s, prev) => {
      if (
        s.on === prev.on &&
        s.result === prev.result &&
        s.theme === prev.theme &&
        s.focus === prev.focus
      )
        return;
      if (map.getSource("hl-soils")) drawSoils();
    });
    map.on("mouseout", () => {
      if (useSoilStore.getState().on) useSoilStore.getState().setFocus(null);
    });
    // Redraw the draft as corners are added or undone.
    const unsubscribe = useParcelStore.subscribe((s, prev) => {
      if (s.preview !== prev.preview && !s.draft) {
        setPreview(map, s.preview);
        if (s.preview) {
          const lons = s.preview.map((p) => p[0]);
          const lats = s.preview.map((p) => p[1]);
          map.fitBounds(
            [
              [Math.min(...lons), Math.min(...lats)],
              [Math.max(...lons), Math.max(...lats)],
            ],
            { padding: 90, maxZoom: 17, duration: 900 },
          );
        }
      }
      if (s.draft === prev.draft) return;
      if (!s.draft) hoverRef.current = null;
      syncDoubleClick();
      if (map.getSource("hl-draft")) setDraft(map, s.draft?.points ?? null, hoverRef.current);
    });
    // The profile route: corners while drawing, then the finished route and the chart's hover.
    const unsubscribeProfile = useProfileStore.subscribe((s, prev) => {
      if (s.active !== prev.active || s.finished !== prev.finished) syncDoubleClick();
      if (s.finished && !prev.finished) {
        // Show the whole route, below the profile panel (which sits over the top of the map).
        const lons = s.points.map((p) => p[0]);
        const lats = s.points.map((p) => p[1]);
        map.fitBounds(
          [
            [Math.min(...lons), Math.min(...lats)],
            [Math.max(...lons), Math.max(...lats)],
          ],
          { padding: { top: 380, bottom: 60, left: 80, right: 80 }, maxZoom: 17, duration: 900 },
        );
      }
      if (!map.getSource("hl-profile")) return;
      const done = s.result?.status === "done" ? s.result.profile : null;
      const hover =
        done && s.hoverD != null
          ? done.pts.reduce((a, b) =>
              Math.abs(b.d - s.hoverD!) < Math.abs(a.d - s.hoverD!) ? b : a,
            ).p
          : null;
      setProfile(map, s.active ? s.points : null, null, hover);
    });
    // A plat laid over the map follows its store: image, fit, opacity and whether it's shown.
    const unsubscribePlat = usePlatStore.subscribe((s, prev) => {
      if (
        s.image === prev.image &&
        s.fit === prev.fit &&
        s.opacity === prev.opacity &&
        s.shown === prev.shown
      )
        return;
      try {
        drawPlat(map);
      } catch {
        // The style is mid-swap: "style.load" draws it again.
      }
    });
    mapRef.current = map;
    setMapHandle(map);
    if (import.meta.env.DEV) Object.assign(window, { __havenlandMap: map });
    return () => {
      unsubscribeSoils();
      unsubscribeScout();
      unsubscribePlat();
      setMapHandle(null);
      stopTheme();
      unsubscribeProfile();
      unsubscribe();
      map.remove();
      mapRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    targetMarker.current?.remove();
    targetMarker.current = null;
    if (!target) return;
    targetMarker.current = new Marker({ color: "#94661F" })
      .setLngLat([target.lon, target.lat])
      .addTo(map);
  }, [target]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    pinMarkers.current.forEach((m) => m.remove());
    pinMarkers.current = pins.map((pin) => {
      const el = document.createElement("button");
      el.type = "button";
      el.title = pin.label;
      el.setAttribute("aria-label", `Saved site: ${pin.label.trim() || "unnamed"}`);
      el.className =
        "h-3.5 w-3.5 rounded-full border-2 border-white bg-[#2E6B59] shadow ring-1 ring-black/20";
      el.addEventListener("click", (e) => {
        e.stopPropagation();
        onPinClickRef.current?.(pin.id);
      });
      return new Marker({ element: el }).setLngLat([pin.lon, pin.lat]).addTo(map);
    });
  }, [pins]);

  useEffect(() => {
    if (visible) mapRef.current?.resize();
  }, [visible]);

  /** Fly to a point when it's chosen from outside the map (e.g. the site list). */
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !target) return;
    // A site with a boundary is framed by its parcel instead (below).
    if (target.siteId && fitRef.current?.key === target.siteId) return;
    const inView = map.getBounds().contains([target.lon, target.lat]);
    if (!inView || map.getZoom() < 9) {
      map.flyTo({ center: [target.lon, target.lat], zoom: Math.max(map.getZoom(), 13) });
    }
  }, [target]);

  /** Opening a site with a parcel: frame the parcel, not a fixed zoom around the pin. */
  const fitKey = fitTo?.key ?? null;
  useEffect(() => {
    const map = mapRef.current;
    const ring = fitRef.current?.ring;
    if (!map || !fitKey || !ring?.length) return;
    const lons = ring.map((p) => p[0]);
    const lats = ring.map((p) => p[1]);
    map.fitBounds(
      [
        [Math.min(...lons), Math.min(...lats)],
        [Math.max(...lons), Math.max(...lats)],
      ],
      { padding: 80, maxZoom: 17, duration: 900 },
    );
  }, [fitKey]);

  useEffect(() => {
    layersRef.current = layers;
    const map = mapRef.current;
    if (map && layers && map.isStyleLoaded()) setLayers(map, layers);
  }, [layers]);

  useEffect(() => {
    parcelsRef.current = parcels;
    const map = mapRef.current;
    if (map?.getSource("hl-parcels")) setParcels(map, parcels);
  }, [parcels]);

  /** Fly to a searched place: fit its outline (a town, a park) or zoom to its point. */
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !focus) return;
    const b = focus.bbox;
    if (b && b.length === 4 && (b[2] - b[0] > 0.002 || b[3] - b[1] > 0.002)) {
      map.fitBounds(
        [
          [b[0], b[1]],
          [b[2], b[3]],
        ],
        { padding: 60, maxZoom: 15, duration: 1600 },
      );
    } else {
      map.flyTo({ center: [focus.lon, focus.lat], zoom: focus.zoom ?? 15, duration: 1600 });
    }
  }, [focus]);

  return <div ref={containerRef} className="h-full w-full" />;
}

/** Drop a repeated last point (a double-click lands as two clicks at the same spot). */
function dedupeTail(points: LonLat[]): LonLat[] {
  const out = [...points];
  while (out.length > 1) {
    const [a, b] = [out[out.length - 2], out[out.length - 1]];
    if (Math.abs(a[0] - b[0]) > 1e-7 || Math.abs(a[1] - b[1]) > 1e-7) break;
    out.pop();
  }
  return out;
}
