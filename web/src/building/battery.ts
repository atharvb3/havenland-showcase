import type { HourlySolar, LoadProfile } from "../api/types";
import { DAYS, type Month } from "./yearRound";

/**
 * Off-grid sizing, hour by hour over a typical year: placed solar (NREL PVWatts hourly) against
 * the household's electricity, through a battery, with a generator for what's left.
 *
 * The household's hours: NREL's End-Use Load Profiles give the hourly and seasonal shape (a
 * county's average single-family home); the year-round model gives the amounts. Appliances,
 * lighting and plugs follow the county home's own hours, scaled to the household's yearly use
 * (EIA RECS by occupants). Each month's heat-pump heating and cooling (the buildings' envelope
 * and the station's degree days) is spread over that month's hours as the county homes' own
 * heating and cooling fall; the well pump evenly. Both datasets are typical years; their hours
 * are put in the site's local standard time (PVWatts's time zone; the load data is in EST).
 *
 * The battery starts full, the year runs twice, and the second is reported. A generator covers
 * whatever the battery can't, hour by hour (it isn't used to charge the battery).
 */

export const HOURS = 8760;

/** NREL Annual Technology Baseline 2025, residential battery storage (LFP): 85% round trip. */
export const ROUND_TRIP = 0.85;
export const ROUND_TRIP_SOURCE =
  "NREL Annual Technology Baseline 2025, residential battery storage";

/** Battery sizes to compare, usable kWh. */
export const BATTERY_KWH = [5, 10, 15, 20, 30, 40, 60, 80, 100];

/** Hour of the year where each month starts. */
const MONTH_START = DAYS.reduce<number[]>((s, d, i) => [...s, (s[i] ?? 0) + d * 24], [0]);

/** A profile's hours moved from its own time zone to another (both standard time). */
export function shiftHours(xs: number[], fromTz: number, toTz: number): number[] {
  const shift = Math.round(toTz - fromTz); // EST 12:00 is MST 10:00: shift -2
  const n = xs.length;
  return xs.map((_, h) => xs[(((h - shift) % n) + n) % n]);
}

export interface HourlyLoad {
  /** kWh in each hour, local standard time. */
  kwh: number[];
  /** Months whose heating or cooling had no county timing to follow, spread evenly instead. */
  evenMonths: number[];
}

/**
 * The household's electricity for each hour: the year-round months' amounts in the county
 * home's hours (see the module note).
 */
export function hourlyLoad(months: Month[], profile: LoadProfile, tz: number): HourlyLoad {
  const total = shiftHours(profile.total, profile.tz, tz);
  const heat = shiftHours(profile.heating, profile.tz, tz);
  const cool = shiftHours(profile.cooling, profile.tz, tz);
  const base = total.map((t, h) => Math.max(0, t - heat[h] - cool[h]));
  const baseSum = base.reduce((a, b) => a + b, 0);
  const yearBase = months.reduce((a, m) => a + m.baseKwh, 0);
  const kwh = base.map((b) => (baseSum > 0 ? (b * yearBase) / baseSum : yearBase / HOURS));
  const evenMonths = new Set<number>();
  months.forEach((m, i) => {
    const [h0, h1] = [MONTH_START[i], MONTH_START[i + 1]];
    const spread = (amount: number, shape: number[]) => {
      if (amount <= 0) return;
      let sum = 0;
      for (let h = h0; h < h1; h++) sum += shape[h];
      if (sum <= 1e-9) evenMonths.add(m.month);
      for (let h = h0; h < h1; h++) kwh[h] += sum > 1e-9 ? (amount * shape[h]) / sum : amount / (h1 - h0);
    };
    spread(m.heatKwh, heat);
    spread(m.coolKwh, cool);
    for (let h = h0; h < h1; h++) kwh[h] += m.pumpKwh / (h1 - h0);
  });
  return { kwh, evenMonths: [...evenMonths].sort((a, b) => a - b) };
} // prettier-ignore

export interface BatteryRun {
  /** Usable capacity, kWh. */
  batteryKwh: number;
  /** What the battery couldn't cover: the generator's kWh a year, its hours, and its peak kW. */
  generatorKwh: number;
  generatorHours: number;
  generatorPeakKw: number;
  /** Solar the battery was too full to take. */
  spilledKwh: number;
  /** Share of the year's use met by solar and battery. */
  solarShare: number;
}

/** One battery size through the year (see the module note). */
export function runBattery(
  solarKwh: number[],
  loadKwh: number[],
  batteryKwh: number,
  roundTrip = ROUND_TRIP,
): BatteryRun {
  const eff = Math.sqrt(roundTrip); // half the loss charging, half discharging
  let soc = batteryKwh;
  let out: BatteryRun = { batteryKwh, generatorKwh: 0, generatorHours: 0, generatorPeakKw: 0, spilledKwh: 0, solarShare: 0 };
  for (let pass = 0; pass < 2; pass++) {
    let gen = 0;
    let hours = 0;
    let peak = 0;
    let spilled = 0;
    let use = 0;
    for (let h = 0; h < loadKwh.length; h++) {
      const net = solarKwh[h] - loadKwh[h];
      use += loadKwh[h];
      if (net >= 0) {
        const into = Math.min(net * eff, batteryKwh - soc);
        soc += into;
        spilled += net - into / eff;
      } else {
        const need = -net;
        const from = Math.min(need, soc * eff);
        soc -= from / eff;
        const short = need - from;
        if (short > 1e-6) {
          gen += short;
          hours++;
          peak = Math.max(peak, short);
        }
      }
    }
    out = { batteryKwh, generatorKwh: gen, generatorHours: hours, generatorPeakKw: peak, spilledKwh: spilled, solarShare: use > 0 ? 1 - gen / use : 1 };
  }
  return out;
} // prettier-ignore

export interface OffGridSizing {
  runs: BatteryRun[];
  /** The smallest compared battery that needs no generator, if any. */
  noGenerator: BatteryRun | null;
  /**
   * Without one, the battery past which more barely helps (within 1% of the largest compared):
   * each day's surplus is already stored and used, so the gap needs more solar or a generator.
   */
  plateau: BatteryRun | null;
  /** The year's solar and use, kWh. */
  solarKwh: number;
  useKwh: number;
  /** The biggest hour of use, kW (a generator or inverter has to carry at least this). */
  peakLoadKw: number;
  evenMonths: number[];
}

export function sizeOffGrid(
  months: Month[],
  solar: HourlySolar,
  kw: number,
  profile: LoadProfile,
  roundTrip = ROUND_TRIP,
): OffGridSizing {
  const load = hourlyLoad(months, profile, solar.tz);
  const pv = solar.kwh_per_kw.map((x) => x * kw);
  const runs = BATTERY_KWH.map((b) => runBattery(pv, load.kwh, b, roundTrip));
  const noGenerator = runs.find((r) => r.generatorKwh < 0.5) ?? null;
  const last = runs[runs.length - 1];
  const plateau = noGenerator
    ? null
    : (runs.find((r) => r.generatorKwh <= last.generatorKwh * 1.01 + 0.5) ?? null);
  return {
    runs,
    noGenerator,
    plateau: plateau && plateau !== last ? plateau : null,
    solarKwh: pv.reduce((a, b) => a + b, 0),
    useKwh: load.kwh.reduce((a, b) => a + b, 0),
    peakLoadKw: Math.max(...load.kwh),
    evenMonths: load.evenMonths,
  };
}
