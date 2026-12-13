import type { GeoJSONSource, Map as MapLibre } from "maplibre-gl";
import type { FeatureCollection } from "geojson";
import type { SoilMap } from "../api/types";
import { soilClass, type SoilTheme } from "../soils/classes";

/**
 * The soil map on the 2D map: SSURGO map-unit polygons filled by class (under the basemap's
 * labels, over the imagery), outlined, and labelled with their map-unit symbols the way the
 * Web Soil Survey labels them. The unit under focus (hover, or picked in the panel) is lit.
 */

const SOURCE = "hl-soils";
export const SOIL_FILL = "hl-soils-fill";
const empty = (): FeatureCollection => ({ type: "FeatureCollection", features: [] });

export function addSoilLayers(map: MapLibre) {
  if (map.getSource(SOURCE)) return;
  const firstLabel = map.getStyle().layers.find((l) => l.type === "symbol")?.id;
  map.addSource(SOURCE, { type: "geojson", data: empty() });
  map.addLayer(
    {
      id: SOIL_FILL,
      type: "fill",
      source: SOURCE,
      layout: { visibility: "none" },
      paint: {
        "fill-color": ["get", "color"],
        "fill-opacity": ["case", ["get", "focus"], 0.7, 0.48],
      },
    },
    firstLabel,
  );
  map.addLayer(
    {
      id: "hl-soils-line",
      type: "line",
      source: SOURCE,
      layout: { visibility: "none", "line-join": "round" },
      paint: {
        "line-color": ["case", ["get", "focus"], "#1b2a23", "#fdfbf5"],
        "line-width": ["case", ["get", "focus"], 2.5, 1.2],
        "line-opacity": 0.9,
      },
    },
    firstLabel,
  );
  map.addLayer({
    id: "hl-soils-label",
    type: "symbol",
    source: SOURCE,
    minzoom: 13,
    layout: {
      visibility: "none",
      "text-field": ["get", "symbol"],
      "text-font": ["Noto Sans Bold"],
      "text-size": 12,
    },
    paint: { "text-color": "#1b2a23", "text-halo-color": "#fdfbf5", "text-halo-width": 1.6 },
  });
}

/** Draw (or hide, with null) the soil map, coloured by the theme. */
export function setSoils(
  map: MapLibre,
  soils: SoilMap | null,
  theme: SoilTheme,
  focus: string | null,
) {
  const source = map.getSource(SOURCE) as GeoJSONSource | undefined;
  if (!source) return;
  const units = new Map((soils?.units ?? []).map((u) => [u.mukey, u]));
  source.setData({
    type: "FeatureCollection",
    features: (soils?.features.features ?? []).map((f) => {
      const unit = units.get(f.properties.mukey);
      return {
        ...f,
        properties: {
          mukey: f.properties.mukey,
          symbol: unit?.symbol ?? "",
          color: unit ? soilClass(unit, theme).color : "#a3a3a3",
          focus: f.properties.mukey === focus,
        },
      };
    }),
  });
  const visibility = soils ? "visible" : "none";
  for (const id of [SOIL_FILL, "hl-soils-line", "hl-soils-label"]) {
    map.setLayoutProperty(id, "visibility", visibility);
  }
}
