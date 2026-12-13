import type { ImageSource, Map as MapLibre } from "maplibre-gl";
import { usePlatStore } from "../store/plat";

const SOURCE = "hl-plat";
const LAYER = "hl-plat-image";

/** Draw (or take away) the georeferenced plat image under the parcel lines. */
export function drawPlat(map: MapLibre) {
  const { image, fit, opacity, shown } = usePlatStore.getState();
  const want = image && fit && shown;
  const source = map.getSource(SOURCE) as ImageSource | undefined;
  if (!want) {
    if (map.getLayer(LAYER)) map.removeLayer(LAYER);
    if (source) map.removeSource(SOURCE);
    return;
  }
  const coordinates = fit.corners.map((c) => [c[0], c[1]]) as [
    [number, number],
    [number, number],
    [number, number],
    [number, number],
  ];
  if (source && (source as ImageSource & { url?: string }).url === image.url) {
    source.setCoordinates(coordinates);
  } else {
    if (map.getLayer(LAYER)) map.removeLayer(LAYER);
    if (source) map.removeSource(SOURCE);
    map.addSource(SOURCE, { type: "image", url: image.url, coordinates });
    // Under the parcel outlines, so a traced boundary stays visible over the plat.
    const before = map.getLayer("hl-parcels-fill") ? "hl-parcels-fill" : undefined;
    map.addLayer({ id: LAYER, type: "raster", source: SOURCE, paint: {} }, before);
  }
  map.setPaintProperty(LAYER, "raster-opacity", opacity);
}
