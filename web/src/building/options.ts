import type { Block } from "../api/types";
import { allRooms, openingSpan, type BuildingPlan } from "./plan";
import { DEFAULT_ASSUMPTIONS, envelope } from "./systems";
import { takeoff } from "./takeoff";

/**
 * What separates the AI Architect's options, measured off each plan by the app (never taken
 * from the model): size, rooms, rough cost, heat loss and south-facing glass.
 */

export interface OptionMetrics {
  floorM2: number;
  bedrooms: number;
  baths: number;
  costUsd: number | null;
  /** Heat loss through the envelope and air leakage, W/K (default assumptions). */
  uaWK: number;
  /** Window and glass-door area on the south wall, for winter sun. */
  southGlassM2: number;
  roofM2: number;
}

export function optionMetrics(plan: BuildingPlan): OptionMetrics {
  const t = takeoff(plan);
  const asBlock: Block = {
    id: "o",
    type: "house",
    position: [0, 0, 0],
    rotation_y: 0,
    scale: 1,
    plan,
  };
  const southGlassM2 = plan.openings
    .filter((o) => o.type !== "door")
    .filter((o) => {
      const span = openingSpan(plan, o);
      return span?.orient === "h" && Math.abs(span.at - plan.depth) < 0.01;
    })
    .reduce((s, o) => s + o.width * o.height, 0);
  return {
    floorM2: t.floorM2,
    bedrooms: allRooms(plan).filter((r) => r.type === "bedroom").length,
    baths: allRooms(plan).filter((r) => r.type === "bath").length,
    costUsd: t.costUsd,
    uaWK: envelope([asBlock], DEFAULT_ASSUMPTIONS).ua,
    southGlassM2,
    roofM2: t.roofM2,
  };
}

/**
 * Which options are best on each measure (lowest cost, heat loss and roofing; most space and
 * sun): every option that ties for best, or none when they're all the same.
 */
export function bestOf(all: OptionMetrics[]): Record<keyof OptionMetrics, number[]> {
  const pick = (f: (m: OptionMetrics) => number | null, high: boolean) => {
    const vals = all.map(f).filter((v): v is number => v != null);
    if (!vals.length) return [];
    const target = high ? Math.max(...vals) : Math.min(...vals);
    const winners = all.flatMap((m, i) => (f(m) === target ? [i] : []));
    return winners.length === all.length ? [] : winners;
  };
  return {
    floorM2: pick((m) => m.floorM2, true),
    bedrooms: pick((m) => m.bedrooms, true),
    baths: pick((m) => m.baths, true),
    costUsd: pick((m) => m.costUsd, false),
    uaWK: pick((m) => m.uaWK, false),
    southGlassM2: pick((m) => m.southGlassM2, true),
    roofM2: pick((m) => m.roofM2, false),
  };
}
