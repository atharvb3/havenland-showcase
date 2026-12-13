import { describe, expect, it } from "vitest";
import type { Block, MonthNormal } from "../../api/types";
import { DEFAULT_ASSUMPTIONS, envelope, heatPumpCopAt, liftKwh, roofArea } from "../systems";
import { TANK_LITRES } from "../sizes";
import { housePlan } from "../templates";
import { DAYS, SCENARIOS, yearRound } from "../yearRound";

// Prescott Love Field's 1991-2020 monthly normals (NOAA NCEI), as the API records them.
const PRECIP = [1.21, 1.28, 0.96, 0.47, 0.47, 0.35, 1.87, 2.46, 1.27, 0.83, 0.82, 0.99];
const HDD = [782.8, 637.0, 533.2, 344.5, 138.0, 13.6, 0.1, 0.8, 25.1, 233.6, 535.3, 810.6];
const CDD = [0, 0, 0, 1, 45.1, 216, 356.5, 303, 137.5, 8.9, 0, 0];
const monthly: MonthNormal[] = PRECIP.map((p, i) => ({
  month: i + 1,
  tavg_f: null,
  precip_in: p,
  snow_in: null,
  heating_degree_days: HDD[i],
  cooling_degree_days: CDD[i],
}));
const block = (type: Block["type"], extra: Partial<Block> = {}): Block => ({
  id: type + Math.random(),
  type,
  position: [0, 0, 0],
  rotation_y: 0,
  scale: 1,
  ...extra,
});
const house = block("house", { plan: housePlan() });
const a = DEFAULT_ASSUMPTIONS;

describe("year-round balance", () => {
  it("moves rain through the tanks month by month", () => {
    const y = yearRound({
      blocks: [house, block("tank"), block("tank")],
      monthly,
      solarMonthlyKwh: null,
      assumptions: a,
    });
    const roof = roofArea(house);
    expect(y.months[7].harvestL).toBeCloseTo(roof * 2.46 * 25.4 * a.runoff, 6);
    expect(y.people).toBe(4);
    expect(y.months[0].useL).toBe(4 * 150 * 31);
    // A small roof can't keep up with four people: every month runs dry, the tanks never fill.
    expect(y.dryMonths).toHaveLength(12);
    expect(y.totals.shortfallL).toBeCloseTo(y.totals.useL - y.totals.harvestL, 0);
    expect(y.storageL).toBe(2 * TANK_LITRES);
    expect(y.months.every((m) => m.storedL <= y.storageL)).toBe(true);
  });

  it("stores the wet months for the dry ones when use is small", () => {
    const light = { ...a, litresPerPersonDay: 5 };
    const y = yearRound({
      blocks: [house, block("tank")],
      monthly,
      solarMonthlyKwh: null,
      assumptions: light,
    });
    expect(y.dryMonths).toEqual([]);
    expect(Math.max(...y.months.map((m) => m.storedL))).toBeGreaterThan(0);
    const total = y.months.reduce((t, m) => t + m.overflowL, 0);
    expect(total).toBeCloseTo(y.totals.harvestL - y.totals.useL, 0); // steady state: the rest spills
  });

  it("balances solar against base use plus a heat pump's heating and cooling", () => {
    const solar = [700, 800, 1100, 1250, 1350, 1300, 1150, 1100, 1050, 950, 750, 650];
    const y = yearRound({
      blocks: [house, block("solar_row", { kw: 8 })],
      monthly,
      solarMonthlyKwh: solar,
      assumptions: a,
    });
    const ua = envelope([house], a).ua;
    const jan = y.months[0];
    expect(jan.heatKwh).toBeCloseTo((ua * 782.8 * (5 / 9) * 24) / 1000 / a.heatPumpCop, 6);
    expect(jan.baseKwh).toBeCloseTo((13_072 * a.nonHvacShare * 31) / 365, 6); // 4 people (RECS)
    expect(jan.netKwh).toBeCloseTo(700 - jan.baseKwh - jan.heatKwh - jan.coolKwh, 6);
    expect(y.months[6].coolKwh).toBeGreaterThan(y.months[0].coolKwh);
    expect(y.shortMonths).toContain(1); // winter: least sun, most heating
    expect(y.batteryKwhPerDay).toBeCloseTo(
      Math.max(...y.months.map((m, i) => -(m.netKwh ?? 0) / DAYS[i])),
      6,
    );
  });

  it("runs what-if scenarios on the same normals", () => {
    const base = yearRound({ blocks: [house], monthly, solarMonthlyKwh: null, assumptions: a });
    const drought = yearRound({
      blocks: [house],
      monthly,
      solarMonthlyKwh: null,
      assumptions: a,
      scenario: SCENARIOS[1],
    });
    expect(drought.totals.harvestL).toBeCloseTo(base.totals.harvestL / 2, 6);
    const cold = yearRound({
      blocks: [house],
      monthly,
      solarMonthlyKwh: null,
      assumptions: a,
      scenario: SCENARIOS[2],
    });
    expect(cold.months[0].heatKwh).toBeCloseTo(base.months[0].heatKwh * 1.25, 6);
    expect(base.totals.solarKwh).toBeNull(); // no solar placed
    expect(base.shortMonths).toEqual([]);
  });

  it("keeps the household's use when the solar yield is unknown", () => {
    const y = yearRound({
      blocks: [house, block("solar_row", { kw: 12 })],
      monthly,
      solarMonthlyKwh: null, // PVWatts gave no answer
      assumptions: a,
    });
    expect(y.solarKw).toBe(12);
    expect(y.totals.solarKwh).toBeNull();
    expect(y.totals.deficitKwh).toBeNull();
    expect(y.shortMonths).toEqual([]); // unknown, not "never short"
    expect(y.batteryKwhPerDay).toBeNull();
    expect(y.totals.useKwh).toBeGreaterThan(0);
    expect(y.months.every((m) => m.netKwh == null)).toBe(true);
  });

  it("heats each month at the COP its mean temperature gives", () => {
    const withT = monthly.map((m, i) => ({
      ...m,
      tavg_f: [20, 25, 35, 45, 55, 65, 75, 72, 60, 48, 33, 22][i],
    }));
    const y = yearRound({ blocks: [house], monthly: withT, solarMonthlyKwh: null, assumptions: a });
    const ua = envelope([house], a).ua;
    const jan = y.months[0];
    expect(jan.copFromTemp).toBe(true);
    expect(jan.heatCop).toBeCloseTo(heatPumpCopAt(((20 - 32) * 5) / 9), 6);
    expect(jan.heatKwh).toBeCloseTo((ua * 782.8 * (5 / 9) * 24) / 1000 / jan.heatCop, 6);
    expect(y.months[0].heatCop).toBeLessThan(y.months[3].heatCop); // January worse than April
    // Without temperatures: the flat COP, said so.
    const flat = yearRound({ blocks: [house], monthly, solarMonthlyKwh: null, assumptions: a });
    expect(flat.months[0].copFromTemp).toBe(false);
    expect(flat.months[0].heatCop).toBe(a.heatPumpCop);
  });

  it("pumps the tanks' shortfall up from the well's water level", () => {
    const blocks = [house, block("tank"), block("well")];
    const y = yearRound({ blocks, monthly, solarMonthlyKwh: null, assumptions: a, wellLiftM: 70 });
    expect(y.pumping).toBe(true);
    const pumped = y.months.reduce((t, m) => t + m.pumpKwh, 0);
    expect(pumped).toBeCloseTo(liftKwh(y.totals.shortfallL, 70), 6);
    const base = yearRound({ blocks, monthly, solarMonthlyKwh: null, assumptions: a });
    expect(y.totals.useKwh - base.totals.useKwh).toBeCloseTo(pumped, 6);
    // No well placed: no pumping, whatever the depth.
    const noWell = yearRound({
      blocks: [house],
      monthly,
      solarMonthlyKwh: null,
      assumptions: a,
      wellLiftM: 70,
    });
    expect(noWell.pumping).toBe(false);
  });

  it("calls the water balance unknown when a month's rain is missing", () => {
    const gap = monthly.map((m, i) => (i === 5 ? { ...m, precip_in: null } : m));
    const y = yearRound({
      blocks: [house, block("well")],
      monthly: gap,
      solarMonthlyKwh: null,
      assumptions: a,
      wellLiftM: 70,
    });
    expect(y.rainKnown).toBe(false);
    expect(y.pumping).toBe(false); // the shortfall isn't known, so neither is the lift
  });
});
