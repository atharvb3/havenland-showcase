import type { Rainfall } from "../api/types";

/**
 * A first size for a culvert where a drainage crosses a drive, by the textbook small-watershed
 * method:
 *
 * 1. Time of concentration: how long water takes from the far end of the drainage to the
 *    crossing (Kirpich 1940), from the longest flow path and its fall. At least 5 minutes.
 * 2. Rain intensity: the design storm's depth over that duration (NOAA Atlas 14, between its
 *    durations on a log-log line), per hour.
 * 3. Peak flow: the rational method, Q = C·i·A, with C the share of the rain that runs off the
 *    ground (the person's number; the classic ASCE table, repeated in FHWA HEC-22 Table 3-1,
 *    gives 0.10–0.30 for unimproved land).
 * 4. Pipe: the smallest stock round pipe that carries Q flowing full (Manning's equation) at the
 *    channel's slope, laid at no less than 0.5 %.
 *
 * Real culverts are often limited by their inlet, not by full flow (FHWA HDS-5): this is a
 * first size for planning and cost, for an engineer to check.
 */

/** Stock round pipe sizes, inches. */
export const PIPE_IN = [12, 15, 18, 24, 30, 36, 42, 48, 54, 60, 72, 84, 96];

/** Manning's n: corrugated steel pipe and smooth-lined plastic (HDPE) or concrete. */
export const PIPES = {
  corrugated: { label: "Corrugated steel", n: 0.024 },
  smooth: { label: "Smooth-lined plastic", n: 0.012 },
} as const;
export type PipeKind = keyof typeof PIPES;

export const MIN_TC_MIN = 5;
export const MIN_PIPE_SLOPE = 0.005;

/** The storm's depth, mm, over any duration from 5 minutes to a day, for one ARI. */
export function depthOver(r: Rainfall | null, ari: number, minutes: number): number | null {
  if (!r || r.status !== "ok") return null;
  const k = r.aris.indexOf(ari);
  if (k < 0) return null;
  const rows = r.durations
    .filter((d) => d.minutes <= 1440)
    .map((d) => [d.minutes, d.depths_mm[k]] as const)
    .sort((a, b) => a[0] - b[0]);
  if (!rows.length) return null;
  const t = Math.min(Math.max(minutes, rows[0][0]), rows[rows.length - 1][0]);
  for (let i = 0; i < rows.length; i++) {
    const [t1, d1] = rows[i];
    if (t1 === t) return d1;
    if (t1 > t && i > 0) {
      const [t0, d0] = rows[i - 1];
      const f = Math.log(t / t0) / Math.log(t1 / t0);
      return Math.exp(Math.log(d0) + f * (Math.log(d1) - Math.log(d0)));
    }
  }
  return rows[rows.length - 1][1];
}

/** Kirpich: minutes for water to cross `lengthM` falling `fallM`. */
export function kirpichMin(lengthM: number, fallM: number): number {
  const ft = lengthM * 3.28084;
  const s = Math.max(fallM / Math.max(lengthM, 1), 1e-4);
  return Math.max(MIN_TC_MIN, 0.0078 * ft ** 0.77 * s ** -0.385);
}

/** Full-flow capacity of a round pipe, m³/s. */
export function pipeCapacity(diameterIn: number, slope: number, n: number): number {
  const d = diameterIn * 0.0254;
  return (1 / n) * ((Math.PI * d * d) / 4) * (d / 4) ** (2 / 3) * Math.sqrt(slope);
}

export interface CulvertSize {
  tcMin: number;
  /** Storm depth over tc, mm, and its intensity, mm/h. */
  depthMm: number;
  intensityMmH: number;
  /** Peak flow, m³/s. */
  peakM3s: number;
  /** The pipe's slope, m/m. */
  slope: number;
  /** Smallest stock pipe that carries it full (null when even the largest doesn't). */
  pipeIn: number | null;
  capacityM3s: number | null;
}

export function sizeCulvert(opts: {
  rain: Rainfall | null;
  ari: number;
  areaM2: number;
  pathM: number;
  fallM: number;
  channelSlope: number;
  c: number;
  pipe: PipeKind;
}): CulvertSize | null {
  const tcMin = kirpichMin(opts.pathM, opts.fallM);
  const depthMm = depthOver(opts.rain, opts.ari, tcMin);
  if (depthMm == null) return null;
  const intensityMmH = depthMm / (tcMin / 60);
  const peakM3s = opts.c * (intensityMmH / 1000 / 3600) * opts.areaM2;
  const slope = Math.max(opts.channelSlope, MIN_PIPE_SLOPE);
  const n = PIPES[opts.pipe].n;
  const pipeIn = PIPE_IN.find((d) => pipeCapacity(d, slope, n) >= peakM3s) ?? null;
  return {
    tcMin,
    depthMm,
    intensityMmH,
    peakM3s,
    slope,
    pipeIn,
    capacityM3s: pipeIn ? pipeCapacity(pipeIn, slope, n) : null,
  };
}
