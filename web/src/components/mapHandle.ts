import type { Map as MapLibre } from "maplibre-gl";

/** The 2D map, for panels that need its view (the land scout scouts what's on screen). */
let current: MapLibre | null = null;

export function setMapHandle(map: MapLibre | null) {
  current = map;
}

export function mapHandle(): MapLibre | null {
  return current;
}
