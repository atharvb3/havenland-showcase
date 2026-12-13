import type { ImageSource, Map as MapLibre } from "maplibre-gl";
import type { Scout } from "../api/types";
import { scoutImage, type ScoutResult } from "../scout/score";

/**
 * The land scout's cells on the 2D map: one image over the scouted box (a pixel a cell, drawn
 * without smoothing), under the basemap's labels. Hidden when there's no result.
 */

const SOURCE = "hl-scout";
const LAYER = "hl-scout-cells";
const BLANK =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=";

function corners(box: Scout["box"]): [[number, number], [number, number], [number, number], [number, number]] {
  const [w, s, e, n] = box;
  return [
    [w, n],
    [e, n],
    [e, s],
    [w, s],
  ];
} // prettier-ignore

export function addScoutLayers(map: MapLibre) {
  if (map.getSource(SOURCE)) return;
  const firstLabel = map.getStyle().layers.find((l) => l.type === "symbol")?.id;
  map.addSource(SOURCE, { type: "image", url: BLANK, coordinates: corners([-1, -1, 1, 1]) });
  map.addLayer(
    {
      id: LAYER,
      type: "raster",
      source: SOURCE,
      layout: { visibility: "none" },
      paint: {
        "raster-resampling": "nearest",
        // Solid zoomed out, where it's read as a map of the area; faint zoomed in, so the
        // roads and land under a spot show through.
        "raster-opacity": ["interpolate", ["linear"], ["zoom"], 11, 1, 15, 0.35],
        "raster-fade-duration": 0,
      },
    },
    firstLabel,
  );
}

/** Draw the scored cells over their box, or hide them (null). */
export function setScout(map: MapLibre, scout: Scout | null, scored: ScoutResult | null) {
  const source = map.getSource(SOURCE) as ImageSource | undefined;
  if (!source || !map.getLayer(LAYER)) return;
  if (!scout || !scored) {
    map.setLayoutProperty(LAYER, "visibility", "none");
    return;
  }
  const canvas = document.createElement("canvas");
  canvas.width = scout.cols;
  canvas.height = scout.rows;
  canvas.getContext("2d")!.putImageData(scoutImage(scout, scored), 0, 0);
  source.updateImage({ url: canvas.toDataURL("image/png"), coordinates: corners(scout.box) });
  map.setLayoutProperty(LAYER, "visibility", "visible");
}
