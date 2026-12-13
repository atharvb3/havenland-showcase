import { describe, expect, it } from "vitest";
import type { Scout, ScoutLayer } from "../../api/types";
import {
  DEFAULT_CRITERIA,
  MATCH,
  NEAR,
  NO,
  UNKNOWN,
  cellAt,
  scoreScout,
  scoutImage,
  testsFor,
} from "../score";

const ok = (values: (number | null)[]): ScoutLayer => ({
  status: "ok",
  source: "test",
  note: null,
  values,
});

/** A 4 × 3 area of 100 m cells; every layer passes everywhere unless a test changes it. */
function area(over: Partial<Record<string, (number | null)[]>> = {}): Scout {
  const n = 12;
  const fill = (v: number) => Array.from({ length: n }, () => v);
  const layers: Scout["layers"] = {
    slope_pct: ok(fill(5)),
    gentle_share: ok(fill(1)),
    flood_share: ok(fill(0)),
    wetland_share: ok(fill(0)),
    burn_prob: ok(fill(0.001)),
    septic_share: ok(fill(1)),
    prime_share: ok(fill(0)),
    road_m: ok(fill(100)),
    town_km: ok(fill(10)),
  };
  for (const [k, v] of Object.entries(over)) layers[k as keyof typeof layers] = ok(v!);
  return { box: [-112, 34, -111.996, 34.003], cols: 4, rows: 3, cell_m: 100, layers, retrieved_at: "" };
} // prettier-ignore

describe("land scout scoring", () => {
  it("matches cells that pass every criterion that's on", () => {
    const r = scoreScout(area(), DEFAULT_CRITERIA);
    expect([...r.status].every((v) => v === MATCH)).toBe(true);
    expect(r.areaM2.match).toBe(12 * 100 * 100);
    expect(r.clusters).toHaveLength(1);
    expect(r.clusters[0].cells).toBe(12);
  });

  it("marks one failed criterion near, with the reason; two or more no", () => {
    const slope = [5, 5, 5, 5, 20, 20, 5, 5, 5, 5, 5, 5];
    const flood = [0, 0, 0, 0, 0, 0.5, 0, 0, 0, 0, 0, 0];
    const r = scoreScout(area({ slope_pct: slope, flood_share: flood }), DEFAULT_CRITERIA);
    expect(r.status[4]).toBe(NEAR);
    expect(r.status[5]).toBe(NO);
    expect(r.onlyReason.slope).toBe(1);
    // The middle row's two failures split the matches into a top-and-right piece and a
    // bottom-left piece, joined at the right: one cluster of 10.
    expect(r.clusters[0].cells).toBe(10);
  });

  it("never matches on an unknown layer or a missing value", () => {
    const s = area({ septic_share: [null, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1] });
    expect(scoreScout(s, DEFAULT_CRITERIA).status[0]).toBe(UNKNOWN);
    s.layers.burn_prob = { status: "unknown", source: "x", note: "timeout", values: [] };
    const r = scoreScout(s, DEFAULT_CRITERIA);
    expect([...r.status].every((v) => v === UNKNOWN)).toBe(true);
    expect(r.unknownLayers).toEqual(["burn_prob"]);
    expect(r.clusters).toHaveLength(0);
    // Turned off, the unknown layer doesn't matter.
    expect(scoreScout(s, { ...DEFAULT_CRITERIA, maxBurnPct: null }).status[1]).toBe(MATCH);
  });

  it("criteria switch on and off, and thresholds move", () => {
    expect(testsFor(DEFAULT_CRITERIA).map((t) => t.id)).toEqual([
      "slope", "flood", "wetland", "burn", "septic", "road", "town",
    ]); // prettier-ignore
    const s = area({ road_m: Array(12).fill(1500) });
    expect(scoreScout(s, DEFAULT_CRITERIA).status[0]).toBe(NEAR);
    expect(scoreScout(s, { ...DEFAULT_CRITERIA, maxRoadM: 2000 }).status[0]).toBe(MATCH);
    expect(scoreScout(s, { ...DEFAULT_CRITERIA, prime: true }).status[0]).toBe(NO);
  });

  it("cluster points sit in their cluster, and the image colours each status", () => {
    const slope = [5, 5, 20, 20, 5, 5, 20, 20, 20, 20, 20, 20];
    const s = area({ slope_pct: slope });
    const r = scoreScout(s, { ...DEFAULT_CRITERIA });
    const c = r.clusters[0];
    expect(c.cells).toBe(4);
    const i = cellAt(s, c.lat, c.lon)!;
    expect(r.status[i]).toBe(MATCH);
    const img = scoutImage(s, r);
    expect(img.data[3]).toBe(170); // a match
    expect(img.data[2 * 4 + 3]).toBe(90); // near
    expect(cellAt(s, 0, 0)).toBeNull();
  });
});
