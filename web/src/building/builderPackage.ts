import { strToU8, zipSync } from "fflate";
import type { Block } from "../api/types";
import { BLOCK_CATALOG } from "../scene/blocks";
import { pathLength, shapeArea, type HeightAt, type LandEdit } from "../terrain/edits";
import { siteEarthworks } from "../terrain/balance";
import { takeoff } from "./takeoff";
import { planToDxf, siteToDxf } from "./dxf";
import { planToIfc } from "./ifc";
import { layoutGeoJson } from "../parcel/geojson";
import { toLandFrame } from "../parcel/geometry";

/**
 * The builder package: one zip a builder can price a job from, made from what Havenland already
 * has for the site. A README (the site, the parcel, what's in the package, what it isn't),
 * the bill of materials (every building's takeoff, and the site's drives, fences, surfaces and
 * homestead blocks), earthworks by edit, the site plan and each building's floor plan as DXF,
 * each building as IFC (placed on the map grid where the elevation is known), the layout as
 * GeoJSON, and the notes pinned on the land with their photos.
 *
 * Quantities are the model's, for pricing and planning: not construction documents. Nothing is
 * priced here that the takeoff doesn't price itself.
 */

const FT = 0.3048;
const SQFT = FT * FT;
const YD3 = 0.764554858;

export interface PackageSite {
  id: string;
  name: string;
  lat: number;
  lon: number;
  boundary: [number, number][] | null;
  parcelId: string | null;
  county: string | null;
  state: string | null;
  acresAssessor: number | null;
  acresMapped: number | null;
  elevationM: number | null;
}

export interface PackageInput {
  site: PackageSite;
  blocks: Block[];
  edits: readonly LandEdit[];
  /** The ground before the edits, for earthworks; null when there's no real land loaded. */
  base: HeightAt | null;
  /** Where the app is served, for links to the report and the drawing set. */
  origin: string;
  /** Photos of notes, fetched by the caller: served path → bytes. */
  photos?: Record<string, Uint8Array>;
  now?: Date;
}

const slug = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "") || "building";

function csv(rows: (string | number | null)[][]): string {
  const cell = (v: string | number | null) => {
    if (v == null) return "";
    const t = typeof v === "number" ? String(Math.round(v * 100) / 100) : v;
    return /[",\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
  };
  return rows.map((r) => r.map(cell).join(",")).join("\r\n") + "\r\n";
}

export function billOfMaterials(blocks: Block[], edits: readonly LandEdit[]): (string | number | null)[][] {
  const rows: (string | number | null)[][] = [["group", "item", "quantity", "unit", "metric", "metric unit", "notes"]];
  const names = new Map<string, number>();
  for (const b of blocks) {
    if (!b.plan || b.existing) continue;
    const n = (names.get(b.plan.name) ?? 0) + 1;
    names.set(b.plan.name, n);
    const g = n > 1 ? `${b.plan.name} ${n}` : b.plan.name;
    const t = takeoff(b.plan);
    const add = (item: string, us: number, uu: string, si: number, su: string, note = "") =>
      rows.push([g, item, us, uu, si, su, note]);
    add("Gross floor area", t.floorM2 / SQFT, "ft²", t.floorM2, "m²", "to the outside face of the walls");
    add("Net floor area", t.netFloorM2 / SQFT, "ft²", t.netFloorM2, "m²");
    add("Exterior walls, net of openings", t.extWallNetM2 / SQFT, "ft²", t.extWallNetM2, "m²", `${b.plan.materials.exterior.replace(/_/g, " ")}; gables ${Math.round(t.gableM2 / SQFT)} ft² included`);
    add("Interior walls, one face", t.intWallM2 / SQFT, "ft²", t.intWallM2, "m²");
    add("Interior lining (drywall, paint)", t.liningM2 / SQFT, "ft²", t.liningM2, "m²");
    add("Ceilings", t.ceilingM2 / SQFT, "ft²", t.ceilingM2, "m²");
    add("Roofing", t.roofM2 / SQFT, "ft²", t.roofM2, "m²", `${b.plan.materials.roof.replace(/_/g, " ")}, ${b.plan.roof.type} at ${b.plan.roof.pitch_deg}°, overhangs included`);
    add("Windows", t.windows, "each", t.windowM2, "m² glass");
    add("Exterior doors", t.extDoors, "each", t.extDoors, "each");
    add("Interior doors", t.intDoors, "each", t.intDoors, "each");
    add("Slab concrete", t.slabM3 / YD3, "yd³", t.slabM3, "m³");
    if (t.basementWallM3 > 0) add("Basement walls, 8 in concrete", t.basementWallM3 / YD3, "yd³", t.basementWallM3, "m³");
    if (t.costUsd != null) add("Rough cost (model)", t.costUsd, "USD", t.costUsd, "USD", "Havenland's rough cost at the US median; get real quotes");
  }
  const counts = new Map<string, number>();
  for (const b of blocks) if (!b.plan && !b.existing) counts.set(b.type, (counts.get(b.type) ?? 0) + 1);
  for (const [type, n] of counts) {
    const c = BLOCK_CATALOG[type as Block["type"]];
    rows.push(["Homestead blocks", c.label, n, "each", n, "each", c.size]);
  }
  const kw = blocks.filter((b) => b.type === "solar_row").reduce((s, b) => s + (b.kw ?? 0), 0);
  if (kw) rows.push(["Homestead blocks", "Solar, total", kw, "kW", kw, "kW", "nameplate"]);
  for (const e of edits) {
    const name = e.name ?? e.type;
    if (e.type === "drive") {
      const L = pathLength(e.shape);
      rows.push(["Site work", `Driveway (${e.surface})`, L / FT, "ft", L, "m", `${Math.round(e.shape.w / FT)} ft wide; ${name}`]);
    } else if (e.type === "fence") {
      const L = pathLength(e.shape);
      rows.push(["Site work", `Fence (${e.kind})`, L / FT, "ft", L, "m", `${Math.round(e.height / FT * 10) / 10} ft tall; posts every ${Math.round(e.post_spacing / FT)} ft`]);
    } else if (e.type === "surface") {
      const A = shapeArea(e.shape);
      rows.push(["Site work", `Surface (${e.material})`, A / SQFT, "ft²", A, "m²", `${Math.round(e.depth * 100)} cm deep; ${name}`]);
    }
  }
  return rows;
} // prettier-ignore

export function builderPackage(input: PackageInput): Uint8Array {
  const { site, blocks, edits } = input;
  const now = input.now ?? new Date();
  const files: Record<string, Uint8Array> = {};
  const ring = site.boundary?.map((p) => toLandFrame(p, site.lat, site.lon)) ?? null;
  const buildings = blocks.filter((b) => b.plan && !b.existing);

  files["bill-of-materials.csv"] = strToU8(csv(billOfMaterials(blocks, edits)));
  if (input.base && edits.length) {
    const ew = siteEarthworks(input.base, edits);
    const rows: (string | number | null)[][] = [["edit", "cut m³", "fill m³", "cut yd³", "fill yd³", "disturbed m²"]];
    for (const it of ew.items) rows.push([it.label, it.cutM3, it.fillM3, it.cutM3 / YD3, it.fillM3 / YD3, it.areaM2]);
    rows.push(["Total", ew.cutM3, ew.fillM3, ew.cutM3 / YD3, ew.fillM3 / YD3, ew.disturbedM2]);
    rows.push(["Topsoil to strip", ew.topsoilM3, null, ew.topsoilM3 / YD3, null, null]);
    files["earthworks.csv"] = strToU8(csv(rows));
  }
  files["drawings/site-plan.dxf"] = strToU8(siteToDxf(blocks, ring, site.name));
  const used = new Map<string, number>();
  for (const b of buildings) {
    const base = slug(b.plan!.name);
    const k = (used.get(base) ?? 0) + 1;
    used.set(base, k);
    const name = k > 1 ? `${base}-${k}` : base;
    files[`drawings/${name}.dxf`] = strToU8(planToDxf(b.plan!));
    files[`bim/${name}.ifc`] = strToU8(
      planToIfc(b.plan!, {
        location: { lat: site.lat, lon: site.lon, elevationM: site.elevationM },
        siteName: site.name,
        placement: { east: b.position[0], south: b.position[2], rotationY: b.rotation_y },
      }),
    );
  }
  files["gis/layout.geojson"] = strToU8(JSON.stringify(layoutGeoJson({ lat: site.lat, lon: site.lon, name: site.name, boundary: site.boundary, blocks, edits })));
  const notes = edits.filter((e): e is Extract<LandEdit, { type: "note" }> => e.type === "note");
  if (notes.length) {
    const rows: (string | number | null)[][] = [["note", "east m", "south m", "photo"]];
    for (const n of notes) {
      const photo = n.photo && input.photos?.[n.photo] ? `photos/${n.photo.split("/").pop()}` : null;
      if (photo) files[photo] = input.photos![n.photo!];
      rows.push([n.text, n.shape.x, n.shape.z, photo]);
    }
    files["notes.csv"] = strToU8(csv(rows));
  }
  const acres = site.acresAssessor != null ? `${site.acresAssessor} acres (assessor)` : site.acresMapped != null ? `${site.acresMapped} acres (mapped)` : "acres unknown";
  const readme = [
    `# Builder package: ${site.name}`,
    ``,
    `Made with Havenland on ${now.toISOString().slice(0, 10)}. A planning package to price the work from: quantities and drawings come from the owner's model, not from construction documents or a survey. Confirm everything on site and with the county.`,
    ``,
    `## The site`,
    `- Location: ${site.lat.toFixed(6)}, ${site.lon.toFixed(6)}`,
    `- Parcel: ${site.parcelId ?? "number unknown"}${site.county ? `, ${site.county} County` : ""}${site.state ? `, ${site.state}` : ""}; ${acres}`,
    `- Land report (print it to PDF): ${input.origin}/report/${site.id}`,
    `- Drawing set (permit-prep packet; print to PDF): ${input.origin}/packet/${site.id}`,
    ``,
    `## In this package`,
    `- bill-of-materials.csv: every building's takeoff (floor, walls, roofing, openings, concrete; rough cost where the model prices it) and the site's drives, fences, surfaces and homestead blocks`,
    input.base && edits.length ? `- earthworks.csv: cut and fill for each land edit, totals, topsoil to strip` : `- (no earthworks: no land edits, or no elevation loaded)`,
    `- drawings/: the site plan and each building's floor plan (DXF, metres)`,
    buildings.length ? `- bim/: each building as IFC4, placed on the site${site.elevationM != null ? " and on the UTM grid" : ""}` : `- (no designed buildings yet)`,
    `- gis/layout.geojson: parcel, footprints, septic, blocks and land edits, in longitude and latitude`,
    notes.length ? `- notes.csv and photos/: the owner's notes pinned on the land` : ``,
    ``,
    `## Buildings`,
    ...buildings.map((b) => {
      const t = takeoff(b.plan!);
      return `- ${b.plan!.name}: ${Math.round(t.floorM2 / SQFT).toLocaleString("en-US")} ft² gross, ${b.plan!.floors ? b.plan!.floors.length + 1 : 1} storey(s), ${b.plan!.materials.exterior.replace(/_/g, " ")} walls, ${b.plan!.materials.roof.replace(/_/g, " ")} roof`;
    }),
    buildings.length ? `` : `- none designed yet`,
  ].filter((l) => l !== undefined).join("\n");
  files["README.md"] = strToU8(readme + "\n");
  return zipSync(files, { level: 6 });
} // prettier-ignore
