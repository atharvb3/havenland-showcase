import type { Block, SoilUnit } from "../api/types";
import { distanceTo, type Footprint } from "./defensible";
import { allRooms, outsideSize } from "./plan";
import { septicParts } from "./septic";
import { DRIVEWAY } from "./sizes";

/**
 * Setback checks for wells and septic systems in a layout. The distances are Havenland's rules
 * of thumb, in the range many US state and county codes use; the county health department sets
 * the real ones (and often asks for more), so every check names its rule.
 */

const FT = 0.3048;

export interface SetbackCheck {
  id: string;
  label: string;
  status: "pass" | "watch" | "fail";
  /** The measured value, in words (feet and metres). */
  value: string;
  rule: string;
}

export interface SetbackInput {
  blocks: Block[];
  /** Parcel boundary in the layout's frame (metres east, south), if drawn. */
  boundary?: [number, number][] | null;
  /** Ground height, for drain-field slope and whether the well sits uphill. */
  heightAt?: ((x: number, z: number) => number | null) | null;
  /**
   * NRCS rating of the soil at the site for septic absorption fields ("Not limited",
   * "Somewhat limited", "Very limited"), so the septic distances aren't read as an all-clear.
   */
  septicRating?: string | null;
  /**
   * The soil map unit at a point in the layout's frame (real land with a soil survey loaded).
   * With it, each drain field is rated by the map units under its own footprint, and the
   * site-point rating above is only the fallback.
   */
  soilAt?: ((x: number, z: number) => SoilUnit | null) | null;
}

/** Building to property line: under this fails; the zoning district sets the real yards. */
export const BUILDING_LINE_MIN_FT = 10;
/** At or past this, a building's clearance reads as comfortable rather than "check". */
export const BUILDING_LINE_EASY_FT = 50;

const ftm = (m: number) => `${Math.round(m / FT)} ft (${m.toFixed(1)} m)`;

/** Distance from a point to the nearest edge of a ring (polyline closed on itself). */
export function toRing(ring: [number, number][], x: number, z: number): number {
  let best = Infinity;
  for (let i = 0; i < ring.length; i++) {
    const [ax, az] = ring[i];
    const [bx, bz] = ring[(i + 1) % ring.length];
    const dx = bx - ax;
    const dz = bz - az;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
    best = Math.min(best, Math.hypot(x - (ax + t * dx), z - (az + t * dz)));
  }
  return best;
}

/** Even-odd point in polygon (ring in the land frame). */
export function insideRing(ring: [number, number][], x: number, z: number): boolean {
  let hit = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, zi] = ring[i];
    const [xj, zj] = ring[j];
    if (zi > z !== zj > z && x < xi + ((z - zi) * (xj - xi)) / (zj - zi)) hit = !hit;
  }
  return hit;
}

/** Corners of a footprint, in the land frame. */
export function corners(f: Footprint): [number, number][] {
  const c = Math.cos(f.rotY);
  const s = Math.sin(f.rotY);
  return [
    [f.halfW, f.halfD],
    [-f.halfW, f.halfD],
    [-f.halfW, -f.halfD],
    [f.halfW, -f.halfD],
  ].map(([u, v]) => [f.x + u * c + v * s, f.z - u * s + v * c]);
}

/** Smallest distance between two footprints (0 if they overlap), sampled along edges. */
export function between(a: Footprint, b: Footprint): number {
  let best = Infinity;
  for (const [p, q] of [
    [a, b],
    [b, a],
  ] as const) {
    const cs = corners(p);
    for (let i = 0; i < 4; i++) {
      const [x0, z0] = cs[i];
      const [x1, z1] = cs[(i + 1) % 4];
      for (let k = 0; k <= 20; k++) {
        const t = k / 20;
        best = Math.min(best, distanceTo(q, x0 + (x1 - x0) * t, z0 + (z1 - z0) * t));
      }
    }
  }
  return best;
}

/** The nearest point of a ring (polyline closed on itself) to a point. */
function nearestOnRing(ring: [number, number][], x: number, z: number): [number, number] {
  let best: [number, number] = ring[0];
  let bestD = Infinity;
  for (let i = 0; i < ring.length; i++) {
    const [ax, az] = ring[i];
    const [bx, bz] = ring[(i + 1) % ring.length];
    const dx = bx - ax;
    const dz = bz - az;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
    const p: [number, number] = [ax + t * dx, az + t * dz];
    const d = Math.hypot(x - p[0], z - p[1]);
    if (d < bestD) [best, bestD] = [p, d];
  }
  return best;
}

/** A building's footprint on the land, to the outside face of its walls. */
export function buildingFootprint(b: Block): Footprint {
  const out = outsideSize(b.plan!);
  return {
    x: b.position[0],
    z: b.position[2],
    halfW: out.w / 2,
    halfD: out.d / 2,
    rotY: b.rotation_y,
  };
}

/**
 * The shortest line from a building's walls to the property line: its length and both ends
 * (land frame), or null when part of the building is outside the parcel.
 */
export function buildingToLine(
  f: Footprint,
  ring: [number, number][],
): { d: number; from: [number, number]; to: [number, number] } | null {
  const cs = corners(f);
  if (!cs.every(([x, z]) => insideRing(ring, x, z))) return null;
  let best = { d: Infinity, from: cs[0], to: cs[0] };
  // Walls to the ring's nearest points, sampled along each wall, and the ring's corners that
  // poke towards the building.
  for (let i = 0; i < 4; i++) {
    const [x0, z0] = cs[i];
    const [x1, z1] = cs[(i + 1) % 4];
    for (let k = 0; k <= 40; k++) {
      const p: [number, number] = [x0 + ((x1 - x0) * k) / 40, z0 + ((z1 - z0) * k) / 40];
      const q = nearestOnRing(ring, ...p);
      const d = Math.hypot(p[0] - q[0], p[1] - q[1]);
      if (d < best.d) best = { d, from: p, to: q };
    }
  }
  const c = Math.cos(f.rotY);
  const s = Math.sin(f.rotY);
  for (const v of ring) {
    const d = distanceTo(f, v[0], v[1]);
    if (d < best.d) {
      // The wall point nearest the ring corner: the corner in the building's axes, clamped.
      const dx = v[0] - f.x;
      const dz = v[1] - f.z;
      const u = Math.max(-f.halfW, Math.min(f.halfW, dx * c - dz * s));
      const w = Math.max(-f.halfD, Math.min(f.halfD, dx * s + dz * c));
      best = { d, from: [f.x + u * c + w * s, f.z - u * s + w * c], to: v };
    }
  }
  return best;
}

/** Whether a straight line between two points passes over a footprint (sampled every 0.25 m). */
export function crosses(
  f: Footprint,
  [x0, z0]: [number, number],
  [x1, z1]: [number, number],
): boolean {
  const n = Math.max(2, Math.ceil(Math.hypot(x1 - x0, z1 - z0) / 0.25));
  for (let k = 1; k < n; k++) {
    if (distanceTo(f, x0 + ((x1 - x0) * k) / n, z0 + ((z1 - z0) * k) / n) === 0) return true;
  }
  return false;
}

/** Buildings with plumbing (a bathroom or kitchen) drain to the septic tank; sheds don't. */
export const plumbed = (b: Block) =>
  !!b.plan && allRooms(b.plan).some((r) => r.type === "bath" || r.type === "kitchen");

/**
 * Which building a septic tank serves: the nearest with plumbing, or the nearest of all when
 * none has any. Returns its index into the footprints given (null without buildings).
 */
export function servedBuilding(
  tank: Footprint,
  buildings: Footprint[],
  plumbing: boolean[],
): number | null {
  if (!buildings.length) return null;
  const pool = plumbing.some(Boolean)
    ? buildings.map((_, i) => i).filter((i) => plumbing[i])
    : buildings.map((_, i) => i);
  let best = pool[0];
  let bestD = between(tank, buildings[best]);
  for (const i of pool.slice(1)) {
    const d = between(tank, buildings[i]);
    if (d < bestD) [best, bestD] = [i, d];
  }
  return best;
}

/** Points spread over a footprint (a cols × rows grid of cell centres), in the land frame. */
export function samplePoints(f: Footprint, cols = 4, rows = 8): [number, number][] {
  const c = Math.cos(f.rotY);
  const s = Math.sin(f.rotY);
  const out: [number, number][] = [];
  for (let i = 0; i < cols; i++) {
    for (let j = 0; j < rows; j++) {
      const u = -f.halfW + ((i + 0.5) * 2 * f.halfW) / cols;
      const v = -f.halfD + ((j + 0.5) * 2 * f.halfD) / rows;
      out.push([f.x + u * c + v * s, f.z - u * s + v * c]);
    }
  }
  return out;
}

/** The point of a footprint nearest (x, z), in the land frame. */
export function nearestPoint(f: Footprint, x: number, z: number): [number, number] {
  const c = Math.cos(f.rotY);
  const s = Math.sin(f.rotY);
  const dx = x - f.x;
  const dz = z - f.z;
  const u = Math.max(-f.halfW, Math.min(f.halfW, dx * c - dz * s));
  const w = Math.max(-f.halfD, Math.min(f.halfD, dx * s + dz * c));
  return [f.x + u * c + w * s, f.z - u * s + w * c];
}

const RANK: Record<string, number> = { "not limited": 0, "somewhat limited": 1, "very limited": 2 };

export interface FieldSoil {
  /** The worst NRCS septic rating covering at least a tenth of the field, or null. */
  rating: string | null;
  /** That rating's map units and the share of the field they cover. */
  units: { unit: SoilUnit; share: number }[];
  share: number;
  /** Share of the field with no soil survey polygon. */
  unmapped: number;
}

/**
 * The soil under a drain field: the map units at points spread over its footprint, and the
 * worst NRCS septic absorption field rating that covers at least 10% of it (a sliver at the
 * edge doesn't decide the field).
 */
export function fieldSoil(
  field: Footprint,
  soilAt: (x: number, z: number) => SoilUnit | null,
): FieldSoil {
  const pts = samplePoints(field);
  const counts = new Map<string, { unit: SoilUnit; n: number }>();
  let unmapped = 0;
  for (const [x, z] of pts) {
    const u = soilAt(x, z);
    if (!u) {
      unmapped++;
      continue;
    }
    const e = counts.get(u.mukey) ?? { unit: u, n: 0 };
    e.n++;
    counts.set(u.mukey, e);
  }
  const all = [...counts.values()].map((e) => ({ unit: e.unit, share: e.n / pts.length }));
  const rated = all.filter((e) => e.share >= 0.1 && e.unit.ratings.septic.rating);
  const worst = rated.reduce<number>(
    (w, e) => Math.max(w, RANK[e.unit.ratings.septic.rating!.toLowerCase()] ?? -1),
    -1,
  );
  const rating = worst < 0 ? null : (Object.keys(RANK).find((k) => RANK[k] === worst) as string);
  const units = rating
    ? rated.filter((e) => e.unit.ratings.septic.rating!.toLowerCase() === rating)
    : [];
  return {
    rating: rating ? rating[0].toUpperCase() + rating.slice(1) : null,
    units,
    share: units.reduce((t, e) => t + e.share, 0),
    unmapped: unmapped / pts.length,
  };
}

/** Ground heights over a footprint: highest, lowest and at its centre (null off the land). */
export function groundSpan(
  f: Footprint,
  heightAt: (x: number, z: number) => number | null,
): { hi: number; lo: number; mid: number } | null {
  const hs = [...samplePoints(f, 3, 5), ...corners(f), [f.x, f.z] as [number, number]].map(
    ([x, z]) => heightAt(x, z),
  );
  if (hs.some((h) => h == null)) return null;
  const mid = heightAt(f.x, f.z)!;
  return { hi: Math.max(...(hs as number[])), lo: Math.min(...(hs as number[])), mid };
}

/**
 * Whether a septic system drains by gravity: the building's ground (at its wall nearest the
 * tank) above the tank's, and the tank's ground above the highest point of its drain field.
 * Positive drops mean downhill. Null when the land's heights don't cover it.
 */
export function septicFall(
  tank: Footprint,
  field: Footprint,
  building: Footprint | null,
  heightAt: (x: number, z: number) => number | null,
): { tankDropM: number | null; fieldDropM: number; fieldMidDropM: number } | null {
  const ht = heightAt(tank.x, tank.z);
  const span = groundSpan(field, heightAt);
  if (ht == null || !span) return null;
  let tankDropM: number | null = null;
  if (building) {
    const hb = heightAt(...nearestPoint(building, tank.x, tank.z));
    if (hb != null) tankDropM = hb - ht;
  }
  return { tankDropM, fieldDropM: ht - span.hi, fieldMidDropM: ht - span.mid };
}

export function setbackChecks({
  blocks,
  boundary,
  heightAt,
  septicRating,
  soilAt,
}: SetbackInput): SetbackCheck[] {
  const wells = blocks.filter((b) => b.type === "well");
  const septics = blocks
    .filter((b) => b.type === "septic")
    .map((b) => septicParts(b.position[0], b.position[2], b.rotation_y));
  const withPlans = blocks.filter((b) => b.plan);
  const buildings: Footprint[] = withPlans.map(buildingFootprint);
  const out: SetbackCheck[] = [];
  const min = (label: string, id: string, d: number, need: number, rule: string) =>
    out.push({ id, label, status: d >= need ? "pass" : "fail", value: ftm(d), rule });
  const several = (i: number, n: number, what: string) => (n > 1 ? ` ${what} ${i + 1}` : "");

  wells.forEach((w, i) => {
    const [x, , z] = w.position;
    const name = `Well${several(i, wells.length, "")}`;
    septics.forEach((s, j) => {
      const sname = `septic${several(j, septics.length, "")}`;
      min(
        `${name} to ${sname} tank`,
        `well${i}-tank${j}`,
        distanceTo(s.tank, x, z),
        50 * FT,
        "≥ 50 ft",
      );
      min(
        `${name} to ${sname} drain field`,
        `well${i}-field${j}`,
        distanceTo(s.field, x, z),
        100 * FT,
        "≥ 100 ft",
      );
      if (heightAt) {
        const hw = heightAt(x, z);
        const hf = heightAt(s.field.x, s.field.z);
        if (hw != null && hf != null) {
          out.push({
            id: `well${i}-uphill${j}`,
            label: `${name} uphill of the ${sname} field`,
            status: hw >= hf ? "pass" : "watch",
            value:
              hw >= hf ? `${(hw - hf).toFixed(1)} m higher` : `${(hf - hw).toFixed(1)} m lower`,
            rule: "a well upslope of the field is safer: groundwater tends to follow the ground",
          });
        }
      }
    });
    buildings.forEach((b, j) => {
      const d = distanceTo(b, x, z);
      if (d < 3 * FT)
        out.push({
          id: `well${i}-bldg${j}`,
          label: `${name} to a building`,
          status: "fail",
          value: ftm(d),
          rule: "≥ 3 ft clear, to reach it for service",
        });
    });
    if (boundary) {
      if (insideRing(boundary, x, z)) {
        min(
          `${name} to the property line`,
          `well${i}-line`,
          toRing(boundary, x, z),
          10 * FT,
          "≥ 10 ft",
        );
      } else {
        out.push({
          id: `well${i}-line`,
          label: `${name} to the property line`,
          status: "fail",
          value: "outside the parcel",
          rule: "≥ 10 ft inside it",
        });
      }
    }
  });

  // The soil's rating comes first, so the distances below aren't read as a go-ahead. With a
  // soil map, each field is rated by the soil under it; else the site point's rating stands in.
  if (soilAt) {
    septics.forEach((s, j) => {
      const sname = `Septic${several(j, septics.length, "")}`;
      const soil = fieldSoil(s.field, soilAt);
      const id = `septic-soil${j}`;
      const label = `Soil under the ${sname.toLowerCase()} drain field (NRCS)`;
      if (!soil.rating) {
        out.push({
          id,
          label,
          status: "watch",
          value:
            soil.unmapped > 0.5
              ? "unknown (no soil survey polygon under the field)"
              : "unknown (the soil there isn't rated for septic fields)",
          rule: "a percolation test and the county decide whether a conventional field works",
        });
        return;
      }
      const very = /very/i.test(soil.rating);
      const not = /not limited/i.test(soil.rating);
      const names = soil.units
        .map((e) => `${e.unit.symbol ?? "?"}${e.unit.component ? ` ${e.unit.component}` : ""}`)
        .join(", ");
      const reasons = [...new Set(soil.units.flatMap((e) => e.unit.ratings.septic.reasons))].slice(
        0,
        3,
      );
      out.push({
        id,
        label,
        status: very ? "fail" : not ? "pass" : "watch",
        value: `${soil.rating} (${names}, ${Math.round(soil.share * 100)}% of the field)${
          reasons.length ? `: ${reasons.join(", ").toLowerCase()}` : ""
        }`,
        rule: very
          ? "a conventional field is unlikely to work as drawn; the distances here are clearances only. Expect a percolation test and an engineered system"
          : not
            ? "rated for the soil survey's main soil; a percolation test still sizes the field"
            : "the distances here are clearances only; a percolation test sizes the field",
      });
    });
  } else if (septics.length && septicRating && /limited/i.test(septicRating)) {
    const very = /very/i.test(septicRating);
    out.push({
      id: "septic-soil",
      label: "Soil for a drain field (NRCS, at the site point)",
      status: very ? "fail" : /not limited/i.test(septicRating) ? "pass" : "watch",
      value: septicRating,
      rule: very
        ? "a conventional field is unlikely to work as drawn; the distances here are clearances only. Expect a percolation test and an engineered system"
        : "the distances here are clearances only; a percolation test sizes the field",
    });
  }

  septics.forEach((s, j) => {
    const sname = `Septic${several(j, septics.length, "")}`;
    // The sewer runs from the building to the tank, then on to the field: the tank belongs
    // between the nearest building and the field, not beyond the field.
    const served = servedBuilding(s.tank, buildings, withPlans.map(plumbed));
    if (served != null) {
      const near = buildings[served];
      const behind = crosses(s.field, [near.x, near.z], [s.tank.x, s.tank.z]);
      out.push({
        id: `tank${j}-order`,
        label: `${sname} tank between ${withPlans[served].plan!.name} and its field`,
        status: behind ? "watch" : "pass",
        value: behind ? "the tank is beyond the field" : "yes",
        rule: behind
          ? "the sewer would cross the field: turn the septic block so its tank faces the building"
          : "sewer from the building to the tank, then on to the field",
      });
    }
    // Gravity: the building drains down to the tank, and the tank down to the field. Uphill
    // needs a sewage pump or a pressure-dosed field, which is a design question, not a pass.
    if (heightAt) {
      const k = served ?? -1;
      const fall = septicFall(s.tank, s.field, k >= 0 ? buildings[k] : null, heightAt);
      if (fall) {
        const bname = k >= 0 ? withPlans[k].plan!.name : null;
        if (fall.tankDropM != null && bname) {
          const down = fall.tankDropM >= 0;
          out.push({
            id: `tank${j}-fall`,
            label: `${sname} tank below ${bname}`,
            status: down ? "pass" : "watch",
            value: down
              ? `${fall.tankDropM.toFixed(1)} m lower`
              : `${(-fall.tankDropM).toFixed(1)} m higher: needs a pump or a deeper tank`,
            rule: down
              ? "the building's sewer runs downhill to the tank"
              : "the sewer would run uphill: a sewage (grinder) pump, a deeper tank, or move the tank downhill of the building",
          });
        }
        const down = fall.fieldDropM >= 0;
        out.push({
          id: `field${j}-fall`,
          label: `${sname} drain field below its tank`,
          status: down ? "pass" : "watch",
          value: down
            ? `${fall.fieldDropM.toFixed(1)} m lower at its highest`
            : fall.fieldMidDropM >= 0
              ? `part of it is ${(-fall.fieldDropM).toFixed(1)} m above the tank: needs a pump / pressure system`
              : `${(-fall.fieldMidDropM).toFixed(1)} m above the tank (centre): needs a pump / pressure system`,
          rule: down
            ? "effluent flows from the tank to the field by gravity"
            : "effluent can't flow uphill: a pump tank and pressure-dosed field, or turn and move the field below the tank",
        });
      }
    }
    buildings.forEach((b, k) => {
      const bname = buildings.length > 1 ? ` ${withPlans[k].plan!.name}` : " the building";
      min(`${sname} tank to${bname}`, `tank${j}-bldg${k}`, between(s.tank, b), 5 * FT, "≥ 5 ft");
      min(
        `${sname} drain field to${bname}`,
        `field${j}-bldg${k}`,
        between(s.field, b),
        10 * FT,
        "≥ 10 ft",
      );
    });
    if (boundary) {
      const cs = corners(s.field);
      if (cs.every(([x, z]) => insideRing(boundary, x, z))) {
        const d = Math.min(...cs.map(([x, z]) => toRing(boundary, x, z)));
        min(`${sname} drain field to the property line`, `field${j}-line`, d, 10 * FT, "≥ 10 ft");
      } else {
        out.push({
          id: `field${j}-line`,
          label: `${sname} drain field to the property line`,
          status: "fail",
          value: "runs outside the parcel",
          rule: "≥ 10 ft inside it",
        });
      }
    }
    if (heightAt) {
      const hs = corners(s.field).map(([x, z]) => heightAt(x, z));
      if (hs.every((h) => h != null)) {
        const [a, b, c, d] = hs as number[];
        // Fall along each side of the field, over its length and width.
        const along = Math.abs((a + b) / 2 - (c + d) / 2) / (2 * s.field.halfD);
        const across = Math.abs((a + d) / 2 - (b + c) / 2) / (2 * s.field.halfW);
        const grade = Math.hypot(along, across) * 100;
        out.push({
          id: `field${j}-slope`,
          label: `${sname} drain field slope`,
          status: grade <= 15 ? "pass" : grade <= 25 ? "watch" : "fail",
          value: `${grade.toFixed(1)}%`,
          rule: "≤ 15% for a conventional field; steeper needs an engineered design",
        });
      }
    }
  });
  // Driveways clear of the septic tank and field: wheels crush the pipes and compact the soil
  // the field drains through (US EPA SepticSmart: don't drive or park on the drain field).
  const drives: Footprint[] = blocks
    .filter((b) => b.type === "driveway")
    .map((b) => ({
      x: b.position[0],
      z: b.position[2],
      halfW: (DRIVEWAY.width / 2) * b.scale,
      halfD: (DRIVEWAY.length / 2) * b.scale,
      rotY: b.rotation_y,
    }));
  if (drives.length) {
    septics.forEach((s, j) => {
      const sname = `Septic${several(j, septics.length, "")}`;
      const d = Math.min(...drives.map((f) => Math.min(between(f, s.field), between(f, s.tank))));
      out.push({
        id: `drive-septic${j}`,
        label: `Driveway clear of the ${sname.toLowerCase()} tank and field`,
        status: d > 0 ? "pass" : "fail",
        value: d > 0 ? ftm(d) : "crosses it",
        rule: "no driving or parking over them (US EPA SepticSmart)",
      });
    });
  }
  // Each building to the property line. The zoning district sets the front, side and rear
  // yards, which can be well over this rule of thumb, so anything short of 50 ft says "check".
  if (boundary) {
    buildings.forEach((b, k) => {
      const name = withPlans[k].plan!.name;
      const gap = buildingToLine(b, boundary);
      if (!gap) {
        out.push({
          id: `bldg${k}-line`,
          label: `${name} to the property line`,
          status: "fail",
          value: "outside the parcel",
          rule: "inside it, clear of the zoning's yards",
        });
        return;
      }
      out.push({
        id: `bldg${k}-line`,
        label: `${name} to the property line`,
        status:
          gap.d < BUILDING_LINE_MIN_FT * FT
            ? "fail"
            : gap.d < BUILDING_LINE_EASY_FT * FT
              ? "watch"
              : "pass",
        value: ftm(gap.d),
        rule: `≥ ${BUILDING_LINE_MIN_FT} ft; the zoning district sets the real front, side and rear yards`,
      });
    });
  }
  return out;
}
