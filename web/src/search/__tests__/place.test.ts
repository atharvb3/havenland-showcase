import { describe, expect, it } from "vitest";
import type { Place } from "../../api/types";
import { isSpot, siteNameFor } from "../place";

const place = (extra: Partial<Place>): Place => ({
  name: "Old Highway 50",
  label: "Old Highway 50, Centerville, Hickman County, Tennessee, 37033, United States",
  lat: 35.77,
  lon: -87.47,
  bbox: null,
  kind: "unclassified",
  ...extra,
});

describe("place search results", () => {
  it("drops a pin for addresses and streets, not for towns or counties", () => {
    expect(isSpot(place({ kind: "unclassified" }))).toBe(true);
    expect(isSpot(place({ kind: "residential" }))).toBe(true);
    expect(isSpot(place({ kind: "house" }))).toBe(true);
    expect(isSpot(place({ kind: "town" }))).toBe(false);
    expect(isSpot(place({ kind: "county" }))).toBe(false);
    // A typed street address is a spot even when it landed on a town.
    expect(isSpot(place({ kind: "town", match: "approximate" }))).toBe(true);
  });

  it("carries the searched address into the site's name, and says when it's only near", () => {
    const q = "  1800 Old Hwy 100,  Centerville, TN ";
    expect(siteNameFor(place({ match: "approximate" }), q)).toBe(
      "Near 1800 Old Hwy 100, Centerville, TN",
    );
    expect(
      siteNameFor(place({ match: "exact", kind: "address" }), "3655 W Oak View Ln, Prescott, AZ"),
    ).toBe("3655 W Oak View Ln, Prescott, AZ");
    // A county address point (no match mark: it is the house's own point).
    expect(
      siteNameFor(
        place({ match: null, kind: "address", label: "3655 W OAK VIEW LN, PRESCOTT, AZ" }),
        "3655 W Oak View Ln, Prescott, AZ",
      ),
    ).toBe("3655 W Oak View Ln, Prescott, AZ");
    expect(siteNameFor(place({ match: null, kind: "farm" }), "Smith farm")).toBe(
      "Old Highway 50, Centerville",
    );
    expect(
      siteNameFor(place({ kind: "coordinates", name: "35.1, -87.4" }), "35.1, -87.4"),
    ).toBeNull();
  });
});
