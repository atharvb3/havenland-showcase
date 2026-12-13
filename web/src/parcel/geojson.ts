import type { Block } from "../api/types";
import { corners } from "../building/setbacks";
import { outsideSize } from "../building/plan";
import { homesteadFootprint } from "../building/sizes";
import { septicParts } from "../building/septic";
import { outline, type LandEdit } from "../terrain/edits";
import { fromLandFrame } from "./geometry";
import { BLOCK_CATALOG } from "../scene/blocks";

/**
 * The land layout as GeoJSON (RFC 7946: WGS 84 longitude and latitude, rings closed and
 * counter-clockwise): the parcel, every block (buildings and homestead blocks as their
 * footprints, wells and tanks as points), the septic tank and drain field, and the land edits
 * as their outlines (notes as points). For GIS (QGIS, ArcGIS, Google Earth via conversion).
 */

type Pt = [number, number];
type Feature = {
  type: "Feature";
  geometry: { type: "Polygon"; coordinates: Pt[][] } | { type: "Point"; coordinates: Pt };
  properties: Record<string, string | number | null>;
};

const round = (v: number) => Math.round(v * 1e7) / 1e7;

function ringOf(points: Pt[], lat: number, lon: number): Pt[] {
  const ll = points.map(([x, z]) => {
    const [lo, la] = fromLandFrame(x, z, lat, lon);
    return [round(lo), round(la)] as Pt;
  });
  // Counter-clockwise (RFC 7946): signed area positive in lon/lat.
  let a = 0;
  for (let i = 0; i < ll.length; i++) {
    const [x0, y0] = ll[i];
    const [x1, y1] = ll[(i + 1) % ll.length];
    a += x0 * y1 - x1 * y0;
  }
  if (a < 0) ll.reverse();
  return [...ll, ll[0]];
}

function polygon(points: Pt[], lat: number, lon: number, properties: Feature["properties"]): Feature {
  return { type: "Feature", geometry: { type: "Polygon", coordinates: [ringOf(points, lat, lon)] }, properties };
} // prettier-ignore

function point(x: number, z: number, lat: number, lon: number, properties: Feature["properties"]): Feature {
  const [lo, la] = fromLandFrame(x, z, lat, lon);
  return { type: "Feature", geometry: { type: "Point", coordinates: [round(lo), round(la)] }, properties };
} // prettier-ignore

const area = (pts: Pt[]) =>
  Math.abs(pts.reduce((s, [x0, z0], i) => {
    const [x1, z1] = pts[(i + 1) % pts.length];
    return s + x0 * z1 - x1 * z0;
  }, 0)) / 2; // prettier-ignore

export function layoutGeoJson(opts: {
  lat: number;
  lon: number;
  name: string;
  /** The parcel as [lon, lat] points, if drawn. */
  boundary: [number, number][] | null;
  blocks: Block[];
  edits: readonly LandEdit[];
}) {
  const { lat, lon } = opts;
  const features: Feature[] = [];
  if (opts.boundary?.length) {
    const ring = [...opts.boundary];
    features.push({
      type: "Feature",
      geometry: { type: "Polygon", coordinates: [[...ring, ring[0]]] },
      properties: { layer: "parcel", name: opts.name },
    });
  }
  for (const b of opts.blocks) {
    const [x, , z] = b.position;
    const label = b.plan?.name ?? BLOCK_CATALOG[b.type].label;
    if (b.existing) {
      if (b.existing.demolish) continue;
      const pts = b.existing.footprint.map(([px, pz]) => [px + x, pz + z] as Pt);
      features.push(polygon(pts, lat, lon, { layer: "existing building", name: b.existing.use ?? "Existing building", area_m2: Math.round(area(pts)) }));
      continue;
    }
    if (b.plan) {
      const s = outsideSize(b.plan);
      const f = { x, z, halfW: s.w / 2, halfD: s.d / 2, rotY: b.rotation_y };
      features.push(polygon(corners(f), lat, lon, { layer: "building", type: b.type, name: label, area_m2: Math.round(s.w * s.d) }));
      continue;
    }
    if (b.type === "septic") {
      const { tank, field } = septicParts(x, z, b.rotation_y);
      features.push(polygon(corners(tank), lat, lon, { layer: "septic tank", name: "Septic tank" }));
      features.push(polygon(corners(field), lat, lon, { layer: "drain field", name: "Drain field", area_m2: Math.round(4 * field.halfW * field.halfD) }));
      continue;
    }
    const size = homesteadFootprint(b.type);
    if (size) {
      const f = { x, z, ...size, rotY: b.rotation_y };
      features.push(polygon(corners(f), lat, lon, { layer: "block", type: b.type, name: label, area_m2: Math.round(4 * size.halfW * size.halfD) }));
    } else {
      features.push(point(x, z, lat, lon, { layer: "block", type: b.type, name: label, kw: b.kw ?? null }));
    }
  }
  for (const e of opts.edits) {
    if (e.type === "note") {
      features.push(point(e.shape.x, e.shape.z, lat, lon, { layer: "note", name: e.text }));
      continue;
    }
    const pts = outline(e.shape, 48);
    const kind = e.type === "surface" ? e.material : e.type === "fence" ? `${e.kind} fence` : e.type;
    features.push(polygon(pts, lat, lon, { layer: "land edit", type: e.type, name: e.name ?? kind, area_m2: Math.round(area(pts)) }));
  }
  return {
    type: "FeatureCollection" as const,
    name: opts.name,
    // Not part of RFC 7946, but read by QGIS and kept by most tools: what this file is.
    havenland: { exported: new Date().toISOString(), note: "Planning layout, not a survey" },
    features,
  };
} // prettier-ignore
