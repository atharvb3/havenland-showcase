import type { SoilMap } from "../api/types";
import { toLandFrame } from "../parcel/geometry";
import { soilClass, type SoilTheme } from "../soils/classes";

/**
 * The soil map draped on the 3D land: each map unit's polygons drawn into the near grid's
 * overlay image (row 0 north, column 0 west, one pixel per grid point), filled by class and
 * outlined, so the land shows the soil boundaries the way the 2D map does.
 */

export interface SoilShape {
  mukey: string;
  color: string;
  /** Rings (outer, then holes) in overlay pixels. */
  rings: [number, number][][];
}

/** Map-unit polygons in overlay pixel coordinates, coloured by the theme. */
export function soilShapes(
  map: SoilMap,
  theme: SoilTheme,
  lat: number,
  lon: number,
  n: number,
  r: number,
): SoilShape[] {
  const cell = (2 * r) / (n - 1);
  const units = new Map(map.units.map((u) => [u.mukey, u]));
  // Pixel centres sit on grid points: grid point (col, row) is pixel [col, col + 1).
  const toPx = (p: number[]): [number, number] => {
    const [x, z] = toLandFrame([p[0], p[1]], lat, lon);
    return [(x + r) / cell + 0.5, (z + r) / cell + 0.5];
  };
  const shapes: SoilShape[] = [];
  for (const f of map.features.features) {
    const unit = units.get(f.properties.mukey);
    const color = unit ? soilClass(unit, theme).color : "#a3a3a3";
    const polygons =
      f.geometry.type === "Polygon" ? [f.geometry.coordinates] : f.geometry.coordinates;
    for (const poly of polygons) {
      shapes.push({
        mukey: f.properties.mukey,
        color,
        rings: poly.map((ring) => ring.map(toPx)),
      });
    }
  }
  return shapes;
}

/**
 * The overlay image: shapes filled at `alpha`, with thin light outlines between units. Drawn at
 * `scale` pixels per grid point (the overlay stretches over the same square), so the unit
 * boundaries stay smooth instead of stepping at the grid's spacing.
 */
export function soilImage(shapes: SoilShape[], n: number, alpha = 0.55, scale = 4): ImageData {
  const canvas = document.createElement("canvas");
  canvas.width = n * scale;
  canvas.height = n * scale;
  const ctx = canvas.getContext("2d")!;
  ctx.scale(scale, scale);
  for (const s of shapes) {
    ctx.beginPath();
    for (const ring of s.rings) {
      ring.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
      ctx.closePath();
    }
    ctx.globalAlpha = alpha;
    ctx.fillStyle = s.color;
    ctx.fill("evenodd");
    ctx.globalAlpha = 0.85;
    ctx.strokeStyle = "#fdfbf5";
    ctx.lineWidth = 0.4;
    ctx.stroke();
  }
  return ctx.getImageData(0, 0, n * scale, n * scale);
}
