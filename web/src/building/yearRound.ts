import type { Block, MonthNormal } from "../api/types";
import { monthlyRainMm } from "./siteInputs";
import { computeSystems, envelope, heatPumpCopAt, liftKwh, type Assumptions } from "./systems";

/**
 * A layout's year, month by month: rain off the roofs into the tanks against the household's
 * water use, and placed solar against the homes' electricity (everything but heating and
 * cooling, plus a heat pump's heating and cooling from the buildings' own envelope).
 *
 * Weather is the nearest NOAA station's 1991-2020 monthly normals; solar is NREL PVWatts's
 * monthly output for the placed kW. Each month's heating COP follows its mean temperature
 * (systems.heatPumpCopAt); a month without one uses the flat COP. With a well placed and its
 * depth to water known, what the tanks can't supply is pumped from the well, and that lift's
 * electricity joins the household's. The tanks run three years from empty and the last year is
 * reported, so the result doesn't depend on a starting level. A scenario scales the normals
 * (a drought year at half the rain, for example); it's a what-if, not a forecast.
 */

export const DAYS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
export const MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];
const MM_PER_IN = 25.4;

export interface Scenario {
  id: string;
  label: string;
  rain: number;
  /** Degree-day multipliers. */
  heating: number;
  cooling: number;
}

export const SCENARIOS: Scenario[] = [
  { id: "normal", label: "Normal year", rain: 1, heating: 1, cooling: 1 },
  { id: "drought", label: "Drought: half the rain", rain: 0.5, heating: 1, cooling: 1 },
  { id: "cold", label: "Cold winter: 25% more heating", rain: 1, heating: 1.25, cooling: 1 },
  { id: "hot", label: "Hot summer: 50% more cooling", rain: 1, heating: 1, cooling: 1.5 },
];

export interface Month {
  month: number;
  /** Litres. */
  harvestL: number;
  useL: number;
  /** Tank level at the month's end, and what the tanks couldn't supply (from a well or haul). */
  storedL: number;
  shortfallL: number;
  overflowL: number;
  /** kWh. */
  solarKwh: number | null;
  baseKwh: number;
  heatKwh: number;
  coolKwh: number;
  /** Lifting the tanks' shortfall from the well (0 without a well depth). */
  pumpKwh: number;
  /** The heat pump's heating COP this month, and whether it came from the month's temperature. */
  heatCop: number;
  copFromTemp: boolean;
  /** Solar minus use: positive is surplus (exported or stored), negative a deficit. */
  netKwh: number | null;
}

export interface YearRound {
  months: Month[];
  totals: {
    harvestL: number;
    useL: number;
    shortfallL: number;
    solarKwh: number | null;
    useKwh: number;
    deficitKwh: number | null;
  };
  /** Months the tanks run dry, and months solar falls short. */
  dryMonths: number[];
  shortMonths: number[];
  /** A battery sized to carry the worst month's daily deficit for one day, kWh (null: none). */
  batteryKwhPerDay: number | null;
  people: number;
  storageL: number;
  /** Placed solar, kW: when it's above 0 and solarKwh is null, the yield is unknown. */
  solarKw: number;
  /** Whether every month's rainfall is in the normals (else the water balance is unknown). */
  rainKnown: boolean;
  /** Whether the well's lift is in the electricity use. */
  pumping: boolean;
}

export interface YearRoundInput {
  blocks: Block[];
  monthly: MonthNormal[];
  /** PVWatts monthly kWh for the placed solar; null when there's none or it's unknown. */
  solarMonthlyKwh: number[] | null;
  assumptions: Assumptions;
  scenario?: Scenario;
  /** Depth to water under a placed well, metres: its lift is added to the electricity use. */
  wellLiftM?: number | null;
}

export function yearRound({
  blocks,
  monthly,
  solarMonthlyKwh,
  assumptions: a,
  scenario = SCENARIOS[0],
  wellLiftM = null,
}: YearRoundInput): YearRound {
  const s = computeSystems({ blocks, precipMmYear: null, solarKwhYear: null, assumptions: a });
  const ua = envelope(blocks, a).ua;
  const toKwh = (degreeDaysF: number) => (ua * degreeDaysF * (5 / 9) * 24) / 1000;
  const solar = s.solarKw > 0 ? solarMonthlyKwh : null;
  const rainKnown = monthlyRainMm(monthly) != null;
  // The well lifts what the tanks run short of, which needs the rain to be known.
  const lift =
    rainKnown && wellLiftM != null && blocks.some((b) => b.type === "well") ? wellLiftM : null;

  let stored = 0;
  let months: Month[] = [];
  for (let year = 0; year < 3; year++) {
    months = monthly.map((m, i) => {
      const harvestL = s.roofM2 * (m.precip_in ?? 0) * MM_PER_IN * a.runoff * scenario.rain;
      const useL = s.people * a.litresPerPersonDay * DAYS[i];
      let level = stored + harvestL - useL;
      const shortfallL = Math.max(0, -level);
      level = Math.max(0, level);
      const overflowL = Math.max(0, level - s.storageL);
      stored = Math.min(level, s.storageL);
      const baseKwh = (s.demandKwhYear * a.nonHvacShare * DAYS[i]) / 365;
      const copFromTemp = m.tavg_f != null;
      const heatCop = copFromTemp ? heatPumpCopAt(((m.tavg_f! - 32) * 5) / 9) : a.heatPumpCop;
      const heatKwh =
        toKwh((m.heating_degree_days ?? 0) * scenario.heating) / Math.max(0.1, heatCop);
      const coolKwh =
        toKwh((m.cooling_degree_days ?? 0) * scenario.cooling) / Math.max(0.1, a.heatPumpCop);
      const pumpKwh = lift != null ? liftKwh(shortfallL, lift) : 0;
      const solarKwh = solar ? solar[i] : null;
      return {
        month: m.month,
        harvestL,
        useL,
        storedL: stored,
        shortfallL,
        overflowL,
        solarKwh,
        baseKwh,
        heatKwh,
        coolKwh,
        pumpKwh,
        heatCop,
        copFromTemp,
        netKwh: solarKwh == null ? null : solarKwh - baseKwh - heatKwh - coolKwh - pumpKwh,
      };
    });
  }
  const sum = (f: (m: Month) => number) => months.reduce((t, m) => t + f(m), 0);
  const useKwh = sum((m) => m.baseKwh + m.heatKwh + m.coolKwh + m.pumpKwh);
  const worst = Math.min(0, ...months.map((m, i) => (m.netKwh ?? 0) / DAYS[i]));
  return {
    months,
    totals: {
      harvestL: sum((m) => m.harvestL),
      useL: sum((m) => m.useL),
      shortfallL: sum((m) => m.shortfallL),
      solarKwh: solar ? sum((m) => m.solarKwh ?? 0) : null,
      useKwh,
      deficitKwh: solar ? sum((m) => Math.max(0, -(m.netKwh ?? 0))) : null,
    },
    dryMonths: s.people > 0 ? months.filter((m) => m.shortfallL > 0.5).map((m) => m.month) : [],
    shortMonths: solar ? months.filter((m) => (m.netKwh ?? 0) < 0).map((m) => m.month) : [],
    batteryKwhPerDay: solar && worst < 0 ? -worst : null,
    people: s.people,
    storageL: s.storageL,
    solarKw: s.solarKw,
    rainKnown,
    pumping: lift != null,
  };
}
