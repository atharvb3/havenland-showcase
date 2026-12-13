import type { GeoJSONSource, Map as MapLibre } from "maplibre-gl";
import type { Feature, FeatureCollection } from "geojson";
import type { LonLat } from "../parcel/geometry";

/** Saved parcel outlines and the one being drawn, as map layers (drawn above everything). */

export interface MapParcel {
  id: string;
  ring: LonLat[];
  active: boolean;
}

const BRASS = "#94661F";
const AMBER = "#E0A548"; // the active parcel, as its fence is drawn in 3D
const CONTOUR = "#2E6B59";
type FC = FeatureCollection;
const empty = (): FC => ({ type: "FeatureCollection", features: [] });

export function addParcelLayers(map: MapLibre) {
  if (map.getSource("hl-parcels")) return;
  map.addSource("hl-parcels", { type: "geojson", data: empty() });
  map.addSource("hl-draft", { type: "geojson", data: empty() });
  map.addLayer({
    id: "hl-parcels-fill",
    type: "fill",
    source: "hl-parcels",
    paint: {
      "fill-color": ["case", ["get", "active"], AMBER, CONTOUR],
      "fill-opacity": ["case", ["get", "active"], 0.12, 0.06],
    },
  });
  // A dark casing under the active outline keeps it readable on aerial photos.
  map.addLayer({
    id: "hl-parcels-casing",
    type: "line",
    source: "hl-parcels",
    filter: ["get", "active"],
    layout: { "line-join": "round" },
    paint: { "line-color": "#1b2a23", "line-width": 5, "line-opacity": 0.45 },
  });
  map.addLayer({
    id: "hl-parcels-line",
    type: "line",
    source: "hl-parcels",
    layout: { "line-join": "round" },
    paint: {
      "line-color": ["case", ["get", "active"], AMBER, CONTOUR],
      "line-width": ["case", ["get", "active"], 2.5, 1.5],
    },
  });
  map.addLayer({
    id: "hl-draft-fill",
    type: "fill",
    source: "hl-draft",
    filter: ["==", ["geometry-type"], "Polygon"],
    paint: { "fill-color": BRASS, "fill-opacity": 0.15 },
  });
  map.addLayer({
    id: "hl-draft-line",
    type: "line",
    source: "hl-draft",
    filter: ["!=", ["geometry-type"], "Point"],
    layout: { "line-join": "round", "line-cap": "round" },
    paint: { "line-color": BRASS, "line-width": 2.5, "line-dasharray": [2, 1.5] },
  });
  map.addLayer({
    id: "hl-draft-corners",
    type: "circle",
    source: "hl-draft",
    filter: ["==", ["geometry-type"], "Point"],
    paint: {
      "circle-radius": ["case", ["get", "first"], 7, 5],
      "circle-color": "#ffffff",
      "circle-stroke-color": BRASS,
      "circle-stroke-width": 2.5,
    },
  });
}

export function setParcels(map: MapLibre, parcels: MapParcel[]) {
  (map.getSource("hl-parcels") as GeoJSONSource | undefined)?.setData({
    type: "FeatureCollection",
    features: parcels.map((p) => ({
      type: "Feature",
      properties: { id: p.id, active: p.active },
      geometry: { type: "Polygon", coordinates: [[...p.ring, p.ring[0]]] },
    })),
  });
}

/** The draft: its corners, and its outline (with the cursor as a would-be next corner). */
export function setDraft(map: MapLibre, points: LonLat[] | null, hover: LonLat | null) {
  const source = map.getSource("hl-draft") as GeoJSONSource | undefined;
  if (!source) return;
  if (!points) return source.setData(empty());
  const path = hover ? [...points, hover] : points;
  const features: Feature[] = points.map((p, i) => ({
    type: "Feature",
    properties: { first: i === 0 },
    geometry: { type: "Point", coordinates: p },
  }));
  if (path.length >= 3) {
    features.unshift({
      type: "Feature",
      properties: {},
      geometry: { type: "Polygon", coordinates: [[...path, path[0]]] },
    });
  } else if (path.length === 2) {
    features.unshift({
      type: "Feature",
      properties: {},
      geometry: { type: "LineString", coordinates: path },
    });
  }
  source.setData({ type: "FeatureCollection", features });
}

/** A found parcel waiting to be accepted: its outline only (a county ring has many corners). */
export function setPreview(map: MapLibre, ring: LonLat[] | null) {
  const source = map.getSource("hl-draft") as GeoJSONSource | undefined;
  if (!source) return;
  if (!ring) return source.setData(empty());
  source.setData({
    type: "FeatureCollection",
    features: [
      {
        type: "Feature",
        properties: {},
        geometry: { type: "Polygon", coordinates: [[...ring, ring[0]]] },
      },
    ],
  });
}
