import type { Scout, ScoutLayerId } from "../api/types";

/**
 * Land scout criteria, applied cell by cell to the layers GET /scout returns. A cell matches
 * when every criterion that's on passes on known values; one with a criterion it can't be
 * judged on (that layer unknown, or no value in the cell) is "unknown", never a match; one that
 * fails a single criterion is "near" (shown faintly, with what ruled it out). Thresholds are
 * the buyer's; the defaults follow the site card's own rules (fit.py): ground under 15% slope,
 * under a 1% yearly chance of wildfire, NRCS septic ratings better than very limited.
 */

export interface Criteria {
  /** The cell's median slope, at most this (%). */
  maxSlopePct: number;
  /** Leave out cells with more than a tenth in FEMA's 100-year floodplain. */
  avoidFlood: boolean;
  /** Leave out cells with more than a tenth in a mapped wetland. */
  avoidWetland: boolean;
  /** Yearly burn probability at most this (%); null: any. */
  maxBurnPct: number | null;
  /** At least half the cell on soil NRCS rates not or somewhat limited for septic fields. */
  septic: boolean;
  /** At least half the cell prime farmland (or prime if drained, irrigated or protected). */
  prime: boolean;
  /** Distance to a mapped road at most this (m); null: any. */
  maxRoadM: number | null;
  /** Distance to a place of 1,000 people or more at most this (km); null: any. */
  maxTownKm: number | null;
}

export const DEFAULT_CRITERIA: Criteria = {
  maxSlopePct: 15,
  avoidFlood: true,
  avoidWetland: true,
  maxBurnPct: 1,
  septic: true,
  prime: false,
  maxRoadM: 800,
  maxTownKm: 40,
};

/** A cell is "in" a floodplain or wetland when more than this share of it is. */
export const SHARE_LIMIT = 0.1;
/** A cell's soil counts when at least this share of it qualifies. */
export const SOIL_SHARE = 0.5;

export interface Test {
  id: string;
  label: string;
  layer: ScoutLayerId;
  pass: (v: number) => boolean;
}

/** The criteria that are on, as tests on one layer each. */
export function testsFor(c: Criteria): Test[] {
  const t: Test[] = [
    {
      id: "slope",
      label: `slope over ${c.maxSlopePct}%`,
      layer: "slope_pct",
      pass: (v) => v <= c.maxSlopePct,
    },
  ];
  if (c.avoidFlood) {
    t.push({
      id: "flood",
      label: "floodplain",
      layer: "flood_share",
      pass: (v) => v <= SHARE_LIMIT,
    });
  }
  if (c.avoidWetland) {
    t.push({
      id: "wetland",
      label: "wetland",
      layer: "wetland_share",
      pass: (v) => v <= SHARE_LIMIT,
    });
  }
  if (c.maxBurnPct != null) {
    const limit = c.maxBurnPct / 100;
    t.push({
      id: "burn",
      label: `wildfire over ${c.maxBurnPct}% a year`,
      layer: "burn_prob",
      pass: (v) => v <= limit,
    });
  }
  if (c.septic) {
    t.push({
      id: "septic",
      label: "soil poor for septic",
      layer: "septic_share",
      pass: (v) => v >= SOIL_SHARE,
    });
  }
  if (c.prime) {
    t.push({
      id: "prime",
      label: "not prime farmland",
      layer: "prime_share",
      pass: (v) => v >= SOIL_SHARE,
    });
  }
  if (c.maxRoadM != null) {
    const limit = c.maxRoadM;
    t.push({
      id: "road",
      label: `road over ${limit} m away`,
      layer: "road_m",
      pass: (v) => v <= limit,
    });
  }
  if (c.maxTownKm != null) {
    const limit = c.maxTownKm;
    t.push({
      id: "town",
      label: `town over ${limit} km away`,
      layer: "town_km",
      pass: (v) => v <= limit,
    });
  }
  return t;
}

export const MATCH = 1;
export const NEAR = 2;
export const NO = 3;
export const UNKNOWN = 4;

export interface Cluster {
  cells: number;
  areaM2: number;
  /** The matching cell nearest the cluster's centre (a point that's surely in it). */
  lat: number;
  lon: number;
}

export interface ScoutResult {
  /** Per cell: MATCH, NEAR, NO or UNKNOWN (row-major from the north-west). */
  status: Uint8Array;
  areaM2: { match: number; near: number; no: number; unknown: number };
  /** For each criterion, how many cells it alone keeps from matching (the "near" cells). */
  onlyReason: Record<string, number>;
  /** Layers a criterion needs that couldn't be read. */
  unknownLayers: ScoutLayerId[];
  /** Connected matching areas, largest first (up to 8). */
  clusters: Cluster[];
}

const KEYS = ["", "match", "near", "no", "unknown"] as const;

export function scoreScout(s: Scout, c: Criteria): ScoutResult {
  const tests = testsFor(c);
  const n = s.cols * s.rows;
  const status = new Uint8Array(n);
  const onlyReason: Record<string, number> = Object.fromEntries(tests.map((t) => [t.id, 0]));
  const unknownLayers = [
    ...new Set(tests.filter((t) => s.layers[t.layer]?.status !== "ok").map((t) => t.layer)),
  ];
  const cellA = s.cell_m * s.cell_m;
  const areaM2 = { match: 0, near: 0, no: 0, unknown: 0 };
  for (let i = 0; i < n; i++) {
    let fails = 0;
    let unknown = 0;
    let last = "";
    for (const t of tests) {
      const layer = s.layers[t.layer];
      const v = layer?.status === "ok" ? layer.values[i] : null;
      if (v == null) unknown++;
      else if (!t.pass(v)) {
        fails++;
        last = t.id;
      }
    }
    if (fails === 0) status[i] = unknown ? UNKNOWN : MATCH;
    else if (fails === 1 && !unknown) {
      status[i] = NEAR;
      onlyReason[last]++;
    } else status[i] = NO;
    const key = KEYS[status[i]];
    if (key) areaM2[key] += cellA;
  }
  return { status, areaM2, onlyReason, unknownLayers, clusters: clustersOf(s, status) };
}

function clustersOf(s: Scout, status: Uint8Array): Cluster[] {
  const { cols, rows } = s;
  const [w, south, e, north] = s.box;
  const seen = new Uint8Array(cols * rows);
  const found: number[][] = [];
  for (let start = 0; start < status.length; start++) {
    if (status[start] !== MATCH || seen[start]) continue;
    const members: number[] = [];
    const stack = [start];
    seen[start] = 1;
    while (stack.length) {
      const i = stack.pop()!;
      members.push(i);
      const r = Math.floor(i / cols);
      const c = i % cols;
      const next = [
        c > 0 ? i - 1 : -1,
        c < cols - 1 ? i + 1 : -1,
        r > 0 ? i - cols : -1,
        r < rows - 1 ? i + cols : -1,
      ];
      for (const j of next) {
        if (j >= 0 && !seen[j] && status[j] === MATCH) {
          seen[j] = 1;
          stack.push(j);
        }
      }
    }
    found.push(members);
  }
  found.sort((a, b) => b.length - a.length);
  return found.slice(0, 8).map((members) => {
    const rowOf = (i: number) => Math.floor(i / cols);
    const mr = members.reduce((a, i) => a + rowOf(i), 0) / members.length;
    const mc = members.reduce((a, i) => a + (i % cols), 0) / members.length;
    const dist = (i: number) => (rowOf(i) - mr) ** 2 + ((i % cols) - mc) ** 2;
    const pick = members.reduce((best, i) => (dist(i) < dist(best) ? i : best), members[0]);
    return {
      cells: members.length,
      areaM2: members.length * s.cell_m * s.cell_m,
      lat: north - ((rowOf(pick) + 0.5) / rows) * (north - south),
      lon: w + (((pick % cols) + 0.5) / cols) * (e - w),
    };
  });
}

const COLOURS: Record<number, [number, number, number, number]> = {
  [MATCH]: [47, 143, 91, 170],
  [NEAR]: [226, 169, 59, 90],
  [NO]: [20, 24, 22, 70],
  [UNKNOWN]: [154, 154, 154, 110],
};

/** The result as an image over the box: matches green, near amber, unknown grey, the rest dim. */
export function scoutImage(s: Scout, r: ScoutResult): ImageData {
  const img =
    typeof ImageData === "undefined"
      ? ({
          width: s.cols,
          height: s.rows,
          data: new Uint8ClampedArray(s.cols * s.rows * 4),
        } as ImageData)
      : new ImageData(s.cols, s.rows);
  for (let i = 0; i < r.status.length; i++) {
    img.data.set(COLOURS[r.status[i]] ?? [0, 0, 0, 0], i * 4);
  }
  return img;
}

/** The cell at a point (row-major index); null outside the box. */
export function cellAt(s: Scout, lat: number, lon: number): number | null {
  const [w, south, e, north] = s.box;
  if (lon < w || lon > e || lat < south || lat > north) return null;
  const c = Math.min(s.cols - 1, Math.floor(((lon - w) / (e - w)) * s.cols));
  const r = Math.min(s.rows - 1, Math.floor(((north - lat) / (north - south)) * s.rows));
  return r * s.cols + c;
}
