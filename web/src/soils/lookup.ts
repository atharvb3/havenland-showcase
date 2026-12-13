import type { SoilMap, SoilUnit } from "../api/types";
import { contains, type LonLat } from "../parcel/geometry";

/** The soil map unit at a point ([lon, lat]), or null outside the map or its polygons. */
export function unitAt(map: SoilMap, [lon, lat]: LonLat): SoilUnit | null {
  const [w, s, e, n] = map.box;
  if (lon < w || lon > e || lat < s || lat > n) return null;
  for (const f of map.features.features) {
    const polys = f.geometry.type === "Polygon" ? [f.geometry.coordinates] : f.geometry.coordinates;
    for (const poly of polys) {
      // Even-odd over the outer ring and its holes.
      let inside = false;
      for (const ring of poly) if (contains(ring as LonLat[], lon, lat)) inside = !inside;
      if (inside) return map.units.find((u) => u.mukey === f.properties.mukey) ?? null;
    }
  }
  return null;
}
