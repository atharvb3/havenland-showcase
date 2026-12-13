import { fromLandFrame, type LonLat } from "./geometry";

/**
 * Deed plotting: a metes-and-bounds description ("thence N 45°30'15" E 210.50 feet…") drawn
 * from its point of beginning, with how well it closes.
 *
 * Each call is a bearing (a quadrant bearing: N or S, an angle, E or W; or "due north" and the
 * like) and a distance (feet, chains, rods, varas or metres). A curve is placed by its chord
 * (the call's "chord bearing" and "chord" distance) and, when the call gives its radius and
 * which way it turns, drawn along its arc, so the area and the perimeter count the arc. Lines
 * that aren't calls ("to an iron pin", "containing 10 acres") are kept as skipped; a piece that
 * starts like a call but can't be read (a bearing over 90°, no distance) makes the plot
 * incomplete, with the reason, and is never guessed at.
 *
 * Feet are US survey feet (1200/3937 m), the unit of most US deeds; the difference from the
 * international foot is 2 parts per million. A vara is the Texas vara (33⅓ inches). Bearings in
 * a deed are measured from its basis of bearings (often magnetic or an old survey's north), not
 * true north: `rotateDeg` turns the whole figure to fit.
 */

const US_FT = 1200 / 3937;
const UNITS: [RegExp, number, string][] = [
  [/^(?:feet|foot|ft\.?|')/i, US_FT, "ft"],
  [/^(?:chains?|chs?\.?)/i, 66 * US_FT, "chains"],
  [/^(?:rods?|poles?|perches?|rds?\.?)/i, 16.5 * US_FT, "rods"],
  [/^(?:varas?|vrs?\.?)/i, (100 / 3 / 12) * US_FT, "varas"],
  [/^(?:met(?:er|re)s?|m)\b/i, 1, "m"],
];
const DISTANCE =
  /\d[\d,]*(?:\.\d+)?\s*(?:feet|foot|ft|'|chains?|chs?|rods?|poles?|perches?|rds?|varas?|vrs?|met(?:er|re)s?|m\b)/i;

export interface Curve {
  radiusM: number;
  /** Which way the curve turns as the call runs: its centre is on that side. */
  turns: "right" | "left";
  /** The angle the arc turns through, radians. */
  deltaRad: number;
  arcM: number;
}

export interface DeedCall {
  /** The text of the call as written. */
  text: string;
  /** Azimuth, degrees clockwise from the deed's north. */
  azimuth: number;
  /** The bearing as read back, e.g. "N 45°30'15\" E". */
  bearing: string;
  metres: number;
  /** The distance as written, e.g. "210.5 ft". */
  distance: string;
  /** Placed by its chord (a curve). */
  chord: boolean;
  /** The curve's arc, when the call gives its radius and which way it turns. */
  curve?: Curve | null;
}

/** A piece of the description that starts like a call and couldn't be read. */
export interface Unread {
  text: string;
  why: string;
}

export interface DeedParse {
  calls: DeedCall[];
  /** Pieces of text that held no call (kept for the person to check). */
  skipped: string[];
  /** Of those, the ones that look like calls: the plot is incomplete while any is here. */
  unread: Unread[];
}

const WORDS: [RegExp, string][] = [
  [/\bnorth\b/gi, "N"],
  [/\bsouth\b/gi, "S"],
  [/\beast\b/gi, "E"],
  [/\bwest\b/gi, "W"],
  [/\b(?:degrees?|deg\.?)/gi, "°"],
  [/\b(?:minutes?|min\.?)/gi, "'"],
  [/\b(?:seconds?|sec\.?)/gi, '"'],
  [/[º˚]/g, "°"],
  [/[′’`]/g, "'"],
  [/[″”]|''/g, '"'],
];

function normalise(text: string): string {
  let t = text;
  for (const [re, to] of WORDS) t = t.replace(re, to);
  return t;
}

const QUADRANT =
  /\b([NS])\s*(\d+(?:\.\d+)?)\s*(?:°|-|\s)?\s*(?:(\d+(?:\.\d+)?)\s*(?:'|-|\s)\s*)?(?:(\d+(?:\.\d+)?)\s*"?\s*)?([EW])\b/i;
const DUE = /\b(?:due\s+)?([NSEW])\b/i;

function quadrantAzimuth(ns: string, deg: number, ew: string): number {
  const n = ns.toUpperCase() === "N";
  const e = ew.toUpperCase() === "E";
  return n ? (e ? deg : 360 - deg) : e ? 180 - deg : 180 + deg;
}

function dms(deg: number): string {
  let d = Math.floor(deg);
  let m = Math.floor((deg - d) * 60);
  let s = Math.round(((deg - d) * 60 - m) * 60);
  if (s === 60) [s, m] = [0, m + 1];
  if (m === 60) [m, d] = [0, d + 1];
  return `${d}°${String(m).padStart(2, "0")}'${String(s).padStart(2, "0")}"`;
}

/** The first length with a unit after `word` in the text, in metres. */
function lengthAfter(text: string, word: RegExp): number | null {
  const w = word.exec(text);
  if (!w) return null;
  const rest = text.slice(w.index + w[0].length);
  const m = /^[^\d]{0,24}?(\d[\d,]*(?:\.\d+)?)\s*/.exec(rest);
  if (!m) return null;
  const unit = UNITS.find(([re]) => re.test(rest.slice(m[0].length)));
  const v = Number(m[1].replace(/,/g, ""));
  return unit && v > 0 ? v * unit[1] : null;
}

/** The arc of a curve call from its radius, its turn and its arc length (or central angle, or
 * else the minor arc on its chord); null when the call doesn't say enough. */
function curveOf(raw: string, chordM: number): Curve | null {
  const radiusM = lengthAfter(raw, /\bradius\b/i);
  const side =
    /\b(?:curve|curving|deflecting|concave)\b[^;]{0,40}?\bto\s+the\s+(right|left)\b/i.exec(raw);
  if (!radiusM || !side || chordM > 2 * radiusM + 1e-6) return null;
  const arcM = lengthAfter(raw, /\barc(?:\s+length|\s+distance)?\b(?!\s*bearing)/i);
  const delta =
    /\b(?:central\s+angle|delta(?:\s+angle)?)\b[^\d]{0,12}(\d+(?:\.\d+)?)\s*°?\s*(?:(\d+(?:\.\d+)?)\s*'\s*)?(?:(\d+(?:\.\d+)?)\s*")?/i.exec(
      normalise(raw),
    );
  let deltaRad = 2 * Math.asin(Math.min(1, chordM / (2 * radiusM)));
  if (arcM) deltaRad = arcM / radiusM;
  else if (delta)
    deltaRad =
      ((Number(delta[1]) + Number(delta[2] ?? 0) / 60 + Number(delta[3] ?? 0) / 3600) * Math.PI) /
      180;
  return {
    radiusM,
    turns: side[1].toLowerCase() as "right" | "left",
    deltaRad,
    arcM: radiusM * deltaRad,
  };
}

/** Why a piece that looks like a call isn't one; null when it doesn't look like a call. */
export function whyUnread(raw: string): string | null {
  const t = normalise(raw);
  const q = /\b([NS])\s*(\d+(?:\.\d+)?)\s*(?:°|-|\s)/i.exec(t);
  const due = /\bdue\s+[NSEW]\b/i.exec(t);
  if (!q && !due) return null;
  if (q && Number(q[2]) > 90)
    return `its bearing's angle is ${q[2]}°: a quadrant bearing is 0–90° from north or south`;
  if (q && !due && !QUADRANT.test(t)) return "its bearing has no E or W";
  const at = q ?? due!;
  if (!DISTANCE.test(t.slice(at.index + at[0].length)))
    return "it has no distance with a unit (feet, chains, rods, varas, metres)";
  return "it couldn't be read as a bearing and a distance";
}

/** One call from a piece of text, or null when it holds no bearing and distance. */
export function parseCall(raw: string): DeedCall | null {
  // A curve: placed by its chord (the text after "chord").
  const chordAt = raw.search(/\bchord\b/i);
  const chord = chordAt >= 0;
  const text = normalise(chord ? raw.slice(chordAt) : raw);
  let azimuth: number;
  let bearing: string;
  let rest: string;
  const q = QUADRANT.exec(text);
  if (q) {
    const deg = Number(q[2]) + Number(q[3] ?? 0) / 60 + Number(q[4] ?? 0) / 3600;
    if (deg > 90) return null;
    azimuth = quadrantAzimuth(q[1], deg, q[5]);
    bearing = `${q[1].toUpperCase()} ${dms(deg)} ${q[5].toUpperCase()}`;
    rest = text.slice(q.index + q[0].length);
  } else {
    const due = DUE.exec(text);
    if (!due) return null;
    const d = due[1].toUpperCase();
    azimuth = { N: 0, E: 90, S: 180, W: 270 }[d]!;
    bearing = { N: "Due north", E: "Due east", S: "Due south", W: "Due west" }[d]!;
    rest = text.slice(due.index + due[0].length);
  }
  // A curve's chord distance follows the word "chord" again ("chord bearing … chord of 119.7
  // feet"), else the first number with a unit after the bearing.
  if (chord) {
    const again = rest.search(/\bchord\b/i);
    if (again >= 0) rest = rest.slice(again);
  }
  const m = /(\d[\d,]*(?:\.\d+)?)\s*/.exec(rest);
  if (!m) return null;
  const value = Number(m[1].replace(/,/g, ""));
  const after = rest.slice(m.index + m[0].length);
  const unit = UNITS.find(([re]) => re.test(after));
  if (!unit || !(value > 0)) return null;
  const metres = value * unit[1];
  return {
    text: raw.trim(),
    azimuth,
    bearing,
    metres,
    distance: `${value.toLocaleString("en-US")} ${unit[2]}`,
    chord,
    curve: chord ? curveOf(raw, metres) : null,
  };
}

/** Split a description into calls ("thence", semicolons, new lines) and read each one. */
export function parseDeed(text: string): DeedParse {
  const pieces = text
    .split(/\bthence\b|;|\n/i)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
  const calls: DeedCall[] = [];
  const skipped: string[] = [];
  const unread: Unread[] = [];
  for (const p of pieces) {
    const c = parseCall(p);
    if (c) calls.push(c);
    else {
      skipped.push(p);
      const why = whyUnread(p);
      if (why) unread.push({ text: p, why });
    }
  }
  return { calls, skipped, unread };
}

export interface DeedPlot {
  /** The corners in the land frame (metres east, south of the point of beginning), the
   * point of beginning first; the last call's end isn't repeated. */
  corners: [number, number][];
  /** The outline as drawn, curves along their arcs (lon, lat). */
  ring: LonLat[];
  /** How far the last call ends from the point of beginning, m; and as 1 in N of the
   * perimeter (null when it closes exactly). */
  misclosureM: number;
  precision: number | null;
  /** Around the figure, curves by their arcs, m. */
  perimeterM: number;
  /** Area of the figure as drawn (closed back to the beginning), m². */
  areaM2: number;
}

const ARC_STEP = Math.PI / 360; // half a degree of arc between drawn points

/** Points along a curve call's arc from `a` to `b` (land frame: x east, z south), without a. */
function arcPoints(a: [number, number], b: [number, number], c: Curve): [number, number][] {
  const [ax, ay, bx, by] = [a[0], -a[1], b[0], -b[1]]; // y north
  const half = Math.hypot(bx - ax, by - ay) / 2;
  if (half < 1e-9) return [b];
  const [ux, uy] = [(bx - ax) / (2 * half), (by - ay) / (2 * half)];
  // The centre is on the turning side; past a half circle, beyond the chord's middle the
  // other way.
  const side = c.turns === "right" ? 1 : -1;
  const off = Math.sqrt(Math.max(0, c.radiusM ** 2 - half ** 2)) * (c.deltaRad > Math.PI ? -1 : 1);
  const cx = (ax + bx) / 2 + side * uy * off;
  const cy = (ay + by) / 2 - side * ux * off;
  const start = Math.atan2(ay - cy, ax - cx);
  const steps = Math.max(2, Math.ceil(c.deltaRad / ARC_STEP));
  const out: [number, number][] = [];
  for (let i = 1; i < steps; i++) {
    // Turning right runs clockwise round the centre: the angle falls.
    const t = start - (side * c.deltaRad * i) / steps;
    out.push([cx + c.radiusM * Math.cos(t), -(cy + c.radiusM * Math.sin(t))]);
  }
  out.push(b);
  return out;
}

/** Walk the calls from the point of beginning (lon, lat). */
export function plotDeed(calls: DeedCall[], pob: LonLat, rotateDeg = 0): DeedPlot | null {
  if (calls.length < 2) return null;
  const pts: [number, number][] = [[0, 0]];
  const drawn: [number, number][] = [[0, 0]];
  let perimeterM = 0;
  for (const c of calls) {
    const az = ((c.azimuth + rotateDeg) * Math.PI) / 180;
    const from = pts[pts.length - 1];
    const to: [number, number] = [
      from[0] + c.metres * Math.sin(az),
      from[1] - c.metres * Math.cos(az),
    ];
    pts.push(to);
    drawn.push(...(c.curve ? arcPoints(from, to, c.curve) : [to]));
    perimeterM += c.curve ? c.curve.arcM : c.metres;
  }
  const end = pts[pts.length - 1];
  const misclosureM = Math.hypot(end[0], end[1]);
  // The last call usually returns to the beginning; don't repeat it as a corner.
  const closes = misclosureM < 0.5;
  const corners = closes ? pts.slice(0, -1) : pts;
  const outline = closes ? drawn.slice(0, -1) : drawn;
  let a = 0;
  for (let i = 0; i < outline.length; i++) {
    const [x0, z0] = outline[i];
    const [x1, z1] = outline[(i + 1) % outline.length];
    a += x0 * z1 - x1 * z0;
  }
  return {
    corners,
    ring: outline.map(([x, z]) => fromLandFrame(x, z, pob[1], pob[0])),
    misclosureM,
    precision: misclosureM > 1e-6 ? perimeterM / misclosureM : null,
    perimeterM,
    areaM2: Math.abs(a) / 2,
  };
}
