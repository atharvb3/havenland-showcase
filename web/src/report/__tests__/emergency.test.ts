import { describe, expect, it } from "vitest";
import type { Emergency, EmergencyPlace } from "../../api/types";
import { driveText, isoText } from "../emergency";

const place = (over: Partial<EmergencyPlace>): EmergencyPlace => ({
  kind: "hospital",
  name: "County Hospital",
  lat: 0,
  lon: 0,
  er: true,
  straight_km: 13.43,
  drive_km: 21.26,
  drive_min: 19.4,
  osm: "way/1",
  ...over,
});
const em = (over: Partial<Emergency>): Emergency => ({
  hospitals: [],
  fire_stations: [],
  er: null,
  fire: null,
  iso_unprotected: null,
  routed: true,
  source: "OSM",
  retrieved_at: "2026-10-31",
  note: null,
  ...over,
});

describe("emergency text", () => {
  it("gives the drive by road, or the straight line when the router didn't answer", () => {
    expect(driveText(place({}))).toBe("County Hospital: 19 min, 13 mi (21.3 km) by road");
    expect(driveText(place({ drive_km: null, drive_min: null, name: null }))).toBe(
      "An unnamed hospital: drive unknown; 8.3 mi (13.4 km) in a straight line",
    );
  });

  it("says what a far station means for insurance, and unknown when unrouted", () => {
    const fire = place({ kind: "fire_station", drive_km: 12.5 });
    expect(isoText(em({ iso_unprotected: true, fire }))).toMatch(
      /More than 5 road miles.*Class 10/,
    );
    expect(isoText(em({ iso_unprotected: true }))).toMatch(/No fire station mapped/);
    expect(isoText(em({ iso_unprotected: false, fire }))).toMatch(/^Within 5 road miles/);
    expect(isoText(em({}))).toMatch(/unknown/);
  });
});
