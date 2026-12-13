import { describe, expect, it } from "vitest";
import type { SoilFrost, SoilFrostStation } from "../../api/types";
import { bracketSentence, bracketWords, pickStation, summary } from "../soilFrost";

// Table Mountain SCAN's winters as the API read them (2026-11-07), and a SNOTEL site above it.
const TABLE: SoilFrostStation = {
  triplet: "808:MT:SCAN",
  name: "Table Mountain",
  network: "SCAN",
  distance_km: 10.1,
  elevation_m: 1362,
  depths_in: [2, 4, 8, 20, 40],
  winters: [
    { winter: 2022, frozen_to_in: 8, not_to_in: 20 },
    { winter: 2023, frozen_to_in: 8, not_to_in: 20 },
    { winter: 2024, frozen_to_in: 20, not_to_in: 40 },
    { winter: 2025, frozen_to_in: 8, not_to_in: 20 },
  ],
};
const HIGH: SoilFrostStation = {
  ...TABLE,
  triplet: "916:MT:SNTL",
  name: "Albro Lake",
  distance_km: 45,
  elevation_m: 2591,
};

describe("measured soil freezing", () => {
  it("uses a station near the site's height", () => {
    const sf: SoilFrost = { stations: [HIGH, TABLE] };
    const p = pickStation(sf, 1240);
    expect(p.station?.name).toBe("Table Mountain");
    expect(p.station && "rise_m" in p ? p.rise_m : null).toBe(122);
    const none = pickStation({ stations: [HIGH] }, 1240);
    expect(none.station).toBeNull();
    expect("reason" in none && none.reason).toBe("The nearest station, Albro Lake (45 km), sits 4,432 ft higher than the site");
    expect(pickStation(sf, null).station?.name).toBe("Albro Lake"); // height unknown: the nearest, said so
  }); // prettier-ignore

  it("groups winters by how deep they froze", () => {
    const s = summary(TABLE);
    expect(s.usual.words).toBe("8 to 20 in");
    expect(s.usual.winters).toEqual([2022, 2023, 2025]);
    expect(s.deepest.words).toBe("20 to 40 in");
    expect([s.n, s.first, s.last]).toEqual([4, 2022, 2025]);
    expect(bracketWords({ frozen_to_in: 40, not_to_in: null })).toBe("40+ in");
    expect(bracketWords({ frozen_to_in: null, not_to_in: 2 })).toBe("none at 2 in");
    expect(bracketSentence(s.usual)).toBe("Below 32 °F to between 8 and 20 in");
    expect(bracketSentence({ frozen_to_in: null, not_to_in: 2 })).toBe(
      "Not below 32 °F even at 2 in",
    );
  });
});
