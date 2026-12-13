import type { Map as MapLibre } from "maplibre-gl";
import { apiUrl } from "../api/client";

/**
 * Optional map layers, drawn beneath the basemap's labels so roads and names stay readable:
 * - satellite: the USGS imagery basemap (US public domain);
 * - terrain: the map itself in 3D, on the open AWS Terrain Tiles (true scale, tilted);
 * - hillshade: relief shading from the same elevation tiles;
 * - flood: FEMA's National Flood Hazard Layer, flood zones (only drawn from ~1:36,000 in);
 * - wildfire: USDA Forest Service Wildfire Risk to Communities, annual burn probability
 *   (CC BY 4.0), in the service's own colours.
 * Satellite and flood come straight from the publisher's server (they allow it: CORS); the
 * wildfire layer comes through the Havenland API.
 */

export type LayerId = "satellite" | "terrain" | "hillshade" | "flood" | "wildfire";

export interface LayerDef {
  id: LayerId;
  /** Drawn as a picture (raster), shaded from elevation (hillshade), or the map's 3D ground. */
  kind: "raster" | "hillshade" | "terrain";
  /** A line under the switch, when it's on. */
  hint?: string;
  label: string;
  attribution: string;
  /** Where the published legend lives (ArcGIS legend JSON), and which layer in it. */
  legend?: { url: string; layerId: number };
  minzoom?: number;
  opacity: number;
  tiles: string;
  maxzoom: number;
}

// Mapzen/Tilezen terrain tiles on AWS Open Data: elevation encoded in RGB ("terrarium").
const TERRAIN_TILES = "https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png";
const TERRAIN_CREDIT =
  "Elevation: Terrain Tiles on AWS Open Data (Mapzen/Tilezen; USGS 3DEP, SRTM, GMTED2010, ETOPO1 and others)";
const FEMA = "https://hazards.fema.gov/arcgis/rest/services/public/NFHL/MapServer";
// The Forest Service's image service doesn't send browsers usable CORS headers, so its tiles
// and legend come through the Havenland API (cached there).
const api = (path: string) => `${window.location.origin}${apiUrl(path)}`;

export const LAYERS: LayerDef[] = [
  {
    id: "satellite",
    kind: "raster",
    label: "Satellite",
    attribution: "Imagery: USGS The National Map (public domain)",
    tiles:
      "https://basemap.nationalmap.gov/arcgis/rest/services/USGSImageryOnly/MapServer/tile/{z}/{y}/{x}",
    maxzoom: 16,
    opacity: 1,
  },
  {
    id: "terrain",
    kind: "terrain",
    label: "3D terrain",
    hint: "True scale. Right-drag (or Ctrl-drag) to tilt and turn; best with Satellite.",
    attribution: TERRAIN_CREDIT,
    tiles: TERRAIN_TILES,
    maxzoom: 15,
    opacity: 1,
  },
  {
    id: "hillshade",
    kind: "hillshade",
    label: "Hillshade",
    hint: "Relief shading, lit from the northwest.",
    attribution: TERRAIN_CREDIT,
    tiles: TERRAIN_TILES,
    maxzoom: 15,
    opacity: 0.5,
  },
  {
    id: "flood",
    kind: "raster",
    label: "Flood zones",
    attribution: "Flood zones: FEMA National Flood Hazard Layer (public domain)",
    tiles: `${FEMA}/export?bbox={bbox-epsg-3857}&bboxSR=3857&imageSR=3857&size=256,256&format=png32&transparent=true&layers=show:28&f=image`,
    legend: { url: `${FEMA}/legend?f=json`, layerId: 28 },
    hint: "FEMA draws zones from street level in (zoom in if you don't see them).",
    // FEMA only draws the zones closer than 1:36,112 (about zoom 14).
    minzoom: 13.5,
    maxzoom: 19,
    opacity: 0.6,
  },
  {
    id: "wildfire",
    kind: "raster",
    label: "Wildfire likelihood",
    attribution:
      "Wildfire: USDA Forest Service, Wildfire Risk to Communities 2024, burn probability (CC BY 4.0)",
    tiles: api("/tiles/wildfire/{z}/{x}/{y}.png"),
    legend: { url: api("/tiles/wildfire/legend"), layerId: 0 },
    maxzoom: 16,
    opacity: 0.55,
  },
];

const sourceId = (id: LayerId) => `hl-${id}`;

/** Add every optional layer (hidden) under the first label layer. Call after the style loads. */
export function addLayers(map: MapLibre) {
  const firstLabel = map.getStyle().layers.find((l) => l.type === "symbol")?.id;
  for (const def of LAYERS) {
    if (map.getSource(sourceId(def.id))) continue;
    if (def.kind === "raster") {
      map.addSource(sourceId(def.id), {
        type: "raster",
        tiles: [def.tiles],
        tileSize: 256,
        maxzoom: def.maxzoom,
        attribution: def.attribution,
      });
    } else {
      // Terrain and hillshade each get their own copy of the elevation source (MapLibre
      // recommends that: they're cached at different zooms).
      map.addSource(sourceId(def.id), {
        type: "raster-dem",
        tiles: [def.tiles],
        tileSize: 256,
        maxzoom: def.maxzoom,
        encoding: "terrarium",
        attribution: def.attribution,
      });
    }
    if (def.kind === "terrain") continue; // the 3D ground is a map setting, not a layer
    map.addLayer(
      def.kind === "raster"
        ? {
            id: sourceId(def.id),
            type: "raster",
            source: sourceId(def.id),
            minzoom: def.minzoom ?? 0,
            layout: { visibility: "none" },
            paint: { "raster-opacity": def.opacity, "raster-fade-duration": 200 },
          }
        : {
            id: sourceId(def.id),
            type: "hillshade",
            source: sourceId(def.id),
            layout: { visibility: "none" },
            paint: {
              "hillshade-exaggeration": def.opacity,
              "hillshade-shadow-color": "#3d4a42",
              "hillshade-highlight-color": "#fffdf5",
            },
          },
      firstLabel,
    );
  }
}

export function setLayers(map: MapLibre, on: Record<LayerId, boolean>) {
  for (const def of LAYERS) {
    if (def.kind === "terrain") {
      const want = on[def.id];
      if (want === !!map.getTerrain()) continue;
      map.setTerrain(want ? { source: sourceId(def.id), exaggeration: 1 } : null);
      if (want) {
        map.setSky({
          "sky-color": "#a9c6dc",
          "horizon-color": "#e9eee9",
          "fog-color": "#e9eee9",
          "sky-horizon-blend": 0.6,
          "horizon-fog-blend": 0.4,
          "fog-ground-blend": 0.7,
          "atmosphere-blend": 0.5,
        });
        if (map.getPitch() < 30) map.easeTo({ pitch: 62, duration: 1200 });
      } else if (map.getPitch() > 0) {
        map.easeTo({ pitch: 0, duration: 800 });
      }
    } else if (map.getLayer(sourceId(def.id))) {
      map.setLayoutProperty(sourceId(def.id), "visibility", on[def.id] ? "visible" : "none");
    }
  }
}

export interface LegendItem {
  label: string;
  image: string; // data URL of the swatch
}

/** A layer's published legend (labels and swatches), as the publisher draws it. */
export async function fetchLegend(def: LayerDef): Promise<LegendItem[]> {
  if (!def.legend) return [];
  const res = await fetch(def.legend.url);
  if (!res.ok) throw new Error(`legend answered ${res.status}`);
  const data = (await res.json()) as {
    layers: {
      layerId: number;
      legend: { label: string; imageData: string; contentType: string }[];
    }[];
  };
  const layer = data.layers.find((l) => l.layerId === def.legend!.layerId);
  return (layer?.legend ?? []).map((x) => ({
    label: x.label,
    image: `data:${x.contentType};base64,${x.imageData}`,
  }));
}
