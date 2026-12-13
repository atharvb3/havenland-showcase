import { describe, expect, it } from "vitest";
import type { LoadProfile } from "../../api/types";
import { HOURS, hourlyLoad, runBattery, shiftHours, sizeOffGrid } from "../battery";
import { DAYS, type Month } from "../yearRound";

const month = (i: number, over: Partial<Month> = {}): Month => ({
  month: i + 1,
  harvestL: 0,
  useL: 0,
  storedL: 0,
  shortfallL: 0,
  overflowL: 0,
  solarKwh: null,
  baseKwh: DAYS[i] * 10, // 10 kWh a day
  heatKwh: 0,
  coolKwh: 0,
  pumpKwh: 0,
  heatCop: 3,
  copFromTemp: true,
  netKwh: null,
  ...over,
});

/** A county home in EST: 1 kWh every hour, with heating only at 06:00 EST in January. */
function profile(): LoadProfile {
  const heating = Array.from({ length: HOURS }, (_, h) => (h < 744 && h % 24 === 6 ? 0.5 : 0));
  return {
    county: "Test County, AZ",
    gisjoin: "G0400250",
    tz: -5,
    homes: 100,
    models: 10,
    total: Array.from({ length: HOURS }, (_, h) => 1 + heating[h]),
    heating,
    cooling: new Array(HOURS).fill(0),
  };
}

describe("the household's hours", () => {
  it("moves EST hours to the site's standard time", () => {
    const xs = Array.from({ length: HOURS }, (_, h) => (h === 12 ? 1 : 0)); // noon EST, Jan 1
    const mst = shiftHours(xs, -5, -7);
    expect(mst.indexOf(1)).toBe(10); // 10 AM in Arizona
  });

  it("keeps the year-round months' amounts and puts heating in the county's heating hours", () => {
    const months = DAYS.map((_, i) => month(i, i === 0 ? { heatKwh: 310, pumpKwh: 31 } : {}));
    const load = hourlyLoad(months, profile(), -7);
    const sum = load.kwh.reduce((a, b) => a + b, 0);
    expect(sum).toBeCloseTo(3650 + 310 + 31, 6);
    // January's heating, 10 kWh a day, all at 04:00 MST (06:00 EST); base 10/24 an hour; pump 1/24.
    expect(load.kwh[4]).toBeCloseTo(10 / 24 + 10 + 1 / 24, 6);
    expect(load.kwh[5]).toBeCloseTo(10 / 24 + 1 / 24, 6);
    expect(load.evenMonths).toEqual([]);
  });

  it("spreads heating evenly in a month the county homes don't heat, and says so", () => {
    const months = DAYS.map((_, i) => month(i, i === 6 ? { heatKwh: 744 } : {}));
    const load = hourlyLoad(months, profile(), -5);
    const july = 181 * 24;
    expect(load.kwh[july + 3]).toBeCloseTo(10 / 24 + 1, 6);
    expect(load.evenMonths).toEqual([7]);
  });
});

describe("a battery through the year", () => {
  // 1 kWh an hour of use; 3 kWh an hour of solar from 06:00 to 17:59, none at night.
  const load = new Array(HOURS).fill(1);
  const solar = Array.from({ length: HOURS }, (_, h) => (h % 24 >= 6 && h % 24 < 18 ? 3 : 0));

  it("with no battery, the generator carries every night", () => {
    const r = runBattery(solar, load, 0);
    expect(r.generatorKwh).toBeCloseTo(12 * 365, 6);
    expect(r.generatorHours).toBe(12 * 365);
    expect(r.generatorPeakKw).toBeCloseTo(1, 6);
    expect(r.solarShare).toBeCloseTo(0.5, 6);
  });

  it("a battery holding a night's use plus its losses needs no generator", () => {
    // A night is 12 kWh delivered: the battery must hold 12 / sqrt(0.85) ≈ 13.0 kWh.
    expect(runBattery(solar, load, 15).generatorKwh).toBeCloseTo(0, 6);
    const small = runBattery(solar, load, 10);
    // 10 kWh stored delivers 10 × sqrt(0.85) a night; the rest from the generator.
    expect(small.generatorKwh).toBeCloseTo((12 - 10 * Math.sqrt(0.85)) * 365, 3);
  });

  it("finds the smallest compared battery that needs no generator", () => {
    const months = DAYS.map((_, i) => month(i, { baseKwh: DAYS[i] * 24 }));
    const flat: LoadProfile = {
      ...profile(),
      total: new Array(HOURS).fill(1),
      heating: new Array(HOURS).fill(0),
    };
    const s = sizeOffGrid(months, { tz: -5, kwh_per_kw: solar.map((x) => x / 3) }, 3, flat);
    expect(s.noGenerator?.batteryKwh).toBe(15);
    expect(s.useKwh).toBeCloseTo(24 * 365, 6);
    expect(s.peakLoadKw).toBeCloseTo(1, 6);
  });
});

describe("when more battery stops helping", () => {
  it("names the size past which the gap needs more solar", () => {
    // Use 2 kWh an hour; solar 3 kWh an hour for 8 hours: 24 a day against 48. A day's surplus
    // (8 kWh) is used each night, so past 10 kWh of battery nothing changes.
    const load = new Array(HOURS).fill(2);
    const pv = Array.from({ length: HOURS }, (_, h) => (h % 24 >= 8 && h % 24 < 16 ? 1 : 0));
    const months = DAYS.map((_, i) => month(i, { baseKwh: DAYS[i] * 48 }));
    const flat: LoadProfile = { ...profile(), total: load, heating: new Array(HOURS).fill(0) };
    const s = sizeOffGrid(months, { tz: -5, kwh_per_kw: pv }, 3, flat);
    expect(s.noGenerator).toBeNull();
    expect(s.plateau?.batteryKwh).toBe(10);
  });
});
