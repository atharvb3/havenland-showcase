import type { GeoJSONSource, Map as MapLibre } from "maplibre-gl";
import type { Feature, FeatureCollection } from "geojson";
import type { LonLat } from "../parcel/geometry";

/** The elevation profile's route on the map, and the point under the chart's pointer. */

const BLUE = "#2f6fa3";
const empty = (): FeatureCollection => ({ type: "FeatureCollection", features: [] });

export function addProfileLayers(map: MapLibre) {
  if (map.getSource("hl-profile")) return;
  map.addSource("hl-profile", { type: "geojson", data: empty() });
  map.addLayer({
    id: "hl-profile-casing",
    type: "line",
    source: "hl-profile",
    filter: ["==", ["geometry-type"], "LineString"],
    layout: { "line-join": "round", "line-cap": "round" },
    paint: { "line-color": "#ffffff", "line-width": 6, "line-opacity": 0.8 },
  });
  map.addLayer({
    id: "hl-profile-line",
    type: "line",
    source: "hl-profile",
    filter: ["==", ["geometry-type"], "LineString"],
    layout: { "line-join": "round", "line-cap": "round" },
    paint: { "line-color": BLUE, "line-width": 3 },
  });
  map.addLayer({
    id: "hl-profile-points",
    type: "circle",
    source: "hl-profile",
    filter: ["==", ["geometry-type"], "Point"],
    paint: {
      "circle-radius": ["case", ["get", "hover"], 7, 4.5],
      "circle-color": ["case", ["get", "hover"], BLUE, "#ffffff"],
      "circle-stroke-color": ["case", ["get", "hover"], "#ffffff", BLUE],
      "circle-stroke-width": 2.5,
    },
  });
}

export function setProfile(
  map: MapLibre,
  points: LonLat[] | null,
  cursor: LonLat | null,
  hover: LonLat | null,
) {
  const source = map.getSource("hl-profile") as GeoJSONSource | undefined;
  if (!source) return;
  if (!points?.length) return source.setData(empty());
  const path = cursor ? [...points, cursor] : points;
  const features: Feature[] = points.map((p) => ({
    type: "Feature",
    properties: { hover: false },
    geometry: { type: "Point", coordinates: p },
  }));
  if (path.length >= 2) {
    features.unshift({
      type: "Feature",
      properties: {},
      geometry: { type: "LineString", coordinates: path },
    });
  }
  if (hover) {
    features.push({
      type: "Feature",
      properties: { hover: true },
      geometry: { type: "Point", coordinates: hover },
    });
  }
  source.setData({ type: "FeatureCollection", features });
}
