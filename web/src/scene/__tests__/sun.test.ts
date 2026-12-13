import { describe, expect, it } from "vitest";
import {
  atSolarHour,
  compassPoint,
  daylightHours,
  clock,
  hourRange,
  studyDays,
  sunAngles,
  sunDirection,
} from "../sun";

const deg = (rad: number) => (rad * 180) / Math.PI;

describe("sunDirection", () => {
  it("puts the June solstice noon sun ~80° up and due south in Phoenix", () => {
    const noon = atSolarHour(new Date(Date.UTC(2026, 5, 21)), -112.07, 12);
    const d = sunDirection(33.45, -112.07, noon);
    expect(deg(Math.asin(d.y))).toBeCloseTo(90 - 33.45 + 23.44, 0);
    expect(Math.abs(d.x)).toBeLessThan(0.02); // not east or west
    expect(d.z).toBeGreaterThan(0); // +z is south
  });

  it("rises in the east and sets in the west", () => {
    const day = new Date(Date.UTC(2026, 2, 20));
    expect(sunDirection(34.6, -112.3, atSolarHour(day, -112.3, 8)).x).toBeGreaterThan(0.5);
    expect(sunDirection(34.6, -112.3, atSolarHour(day, -112.3, 16)).x).toBeLessThan(-0.5);
  });

  it("is below the horizon at local midnight", () => {
    const midnight = atSolarHour(new Date(Date.UTC(2026, 9, 14)), -112.3, 0);
    expect(sunDirection(34.6, -112.3, midnight).y).toBeLessThan(0);
  });
});

describe("sun study helpers", () => {
  it("reads elevation and compass bearing from a direction", () => {
    const noon = atSolarHour(new Date(Date.UTC(2026, 5, 21)), -112.07, 12);
    const { elevation, azimuth } = sunAngles(sunDirection(33.45, -112.07, noon));
    expect(elevation).toBeCloseTo(80, 0);
    // (Solar time here ignores the equation of time, ~2 min in June: a few degrees of bearing
    // when the sun is this high.)
    expect(Math.abs(azimuth - 180)).toBeLessThan(8);
    expect(compassPoint(azimuth)).toBe("S");
    expect(compassPoint(135)).toBe("SE");
    expect(compassPoint(359)).toBe("N");
  });

  it("finds sunrise and sunset symmetric about solar noon", () => {
    const day = daylightHours(34.6, -112.3, new Date(Date.UTC(2026, 2, 20)))!;
    // At the equinox the day is a little over 12 h (refraction and the sun's disc).
    expect(day.sunset - day.sunrise).toBeGreaterThan(12);
    expect(day.sunset - day.sunrise).toBeLessThan(12.3);
    expect((day.sunrise + day.sunset) / 2).toBeCloseTo(12, 0);
  });

  it("makes June days longer than December days, and none at all in polar night", () => {
    const [, jun, , dec] = studyDays(new Date(Date.UTC(2026, 0, 5))).map((s) =>
      daylightHours(34.6, -112.3, s.day)!,
    );
    // Prescott, AZ: about 14 h 25 m in June and 9 h 50 m in December.
    expect(jun.sunset - jun.sunrise).toBeCloseTo(14.4, 0);
    expect(dec.sunset - dec.sunrise).toBeCloseTo(9.85, 0);
    expect(daylightHours(78, 15, new Date(Date.UTC(2026, 11, 21)))).toBeNull();
  });
});

describe("sun study controls", () => {
  it("formats solar clock times without a 60th minute", () => {
    expect(clock(10.5)).toBe("10:30");
    expect(clock(6.999)).toBe("7:00");
  });

  it("brackets the day for the slider", () => {
    const [lo, hi] = hourRange(34.6, -112.3, new Date(Date.UTC(2026, 11, 21)));
    expect(lo).toBeGreaterThan(6.5);
    expect(hi).toBeLessThan(17.5);
    expect(hourRange(78, 15, new Date(Date.UTC(2026, 11, 21)))).toEqual([5, 19.5]);
  });

  it("starts with today and uses this year's solstices", () => {
    const days = studyDays(new Date(Date.UTC(2027, 3, 2)));
    expect(days.map((d) => d.id)).toEqual(["today", "jun", "mar", "dec"]);
    expect(days[1].day.toISOString().slice(0, 10)).toBe("2027-06-21");
  });
});
