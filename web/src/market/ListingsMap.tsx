import { useEffect, useRef } from "react";
import {
  LngLatBounds,
  Map as MapLibre,
  Marker,
  NavigationControl,
  setWorkerUrl,
} from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url";
import type { MarketListing } from "../api/types";
import { themeIsDark } from "../theme";
import { shortPrice } from "./format";

setWorkerUrl(workerUrl);

// The same free OpenFreeMap basemaps as the app's map (no key; the style carries attribution).
const STYLE = "https://tiles.openfreemap.org/styles/liberty";
const DARK_STYLE = "https://tiles.openfreemap.org/styles/dark";

/** The listings as price pins on a map; a pin opens its listing. */
export default function ListingsMap({ listings }: { listings: MarketListing[] }) {
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<MapLibre | null>(null);
  useEffect(() => {
    const m = new MapLibre({
      container: box.current!,
      style: themeIsDark() ? DARK_STYLE : STYLE,
      center: [-104, 40],
      zoom: 3.4,
      attributionControl: { compact: true },
    });
    m.addControl(new NavigationControl({ showCompass: false }), "top-right");
    map.current = m;
    return () => {
      m.remove();
      map.current = null;
    };
  }, []);
  useEffect(() => {
    const m = map.current;
    if (!m) return;
    const markers = listings.map((l) => {
      const el = document.createElement("a");
      el.href = `/listings/${encodeURIComponent(l.id)}`;
      el.textContent = l.price_usd == null ? "Ask" : shortPrice(l.price_usd);
      el.title = `${l.title}${l.example ? " (example, not for sale)" : ""}`;
      el.className = `rounded-full border px-2 py-0.5 text-xs font-medium shadow ${
        l.example
          ? "border-[#9a6a10]/60 bg-[#fdf4dc] text-[#7a520a]"
          : "border-contour bg-paper text-ink"
      }`;
      return new Marker({ element: el }).setLngLat([l.lon, l.lat]).addTo(m);
    });
    if (listings.length) {
      const b = new LngLatBounds();
      listings.forEach((l) => b.extend([l.lon, l.lat]));
      m.fitBounds(b, { padding: 60, maxZoom: 11, duration: 0 });
    }
    return () => markers.forEach((mk) => mk.remove());
  }, [listings]);
  return (
    <div ref={box} className="h-[60vh] w-full overflow-hidden rounded-xl border border-rule" />
  );
}
