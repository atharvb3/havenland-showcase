import { describe, expect, it } from "vitest";
import type { Site } from "../../api/types";
import { doctrineOf, siteState, verifyItems, waterRights } from "../verify";

const site = (extra: Partial<Site> = {}): Site => ({
  id: "s",
  name: "S",
  lat: 35,
  lon: -100,
  created_at: "2026-10-26",
  ...extra,
});

describe("verify in person", () => {
  it("knows the western, eastern and mixed water-law states", () => {
    expect(doctrineOf("AZ")).toBe("prior");
    expect(doctrineOf("MT")).toBe("prior");
    expect(doctrineOf("TN")).toBe("riparian");
    expect(doctrineOf("AR")).toBe("riparian");
    expect(doctrineOf("WA")).toBe("mixed");
    expect(doctrineOf("HI")).toBeNull();
  });

  it("takes the state from the county record first, else the nearest town", () => {
    expect(siteState("MT", "Three Forks, MT")).toMatchObject({ code: "MT", from: "parcel" });
    expect(siteState(null, "Centerville, TN")).toMatchObject({ code: "TN", from: "town" });
    expect(siteState(null, null)).toBeNull();
  });

  it("words water rights for the state, and never claims prior appropriation in the east", () => {
    const tn = waterRights(siteState(null, "Centerville, TN"));
    expect(tn.text).toContain("Tennessee (going by the nearest town) generally follows riparian");
    expect(tn.text).not.toMatch(/prior appropriation/i);
    expect(tn.text).toContain("state water agency");
    const az = waterRights(siteState("AZ", null));
    expect(az.text).toMatch(/^Arizona generally follows prior appropriation/);
    expect(waterRights(null).text).toMatch(/Western states mostly/);
  });

  it("knows when the site has a county parcel, a drawn one, or none", () => {
    const ring = { area_m2: 1, acres: 1, perimeter_m: 1, points: 4, contains_site: true };
    const county = verifyItems(
      site({
        parcel: ring,
        parcel_source: {
          parcel_id: "1",
          county: "Yavapai",
          state: "AZ",
          acres_assessor: 4.27,
          legal: null,
          zoning: "R1L-175",
          source: "Yavapai County GIS",
          retrieved_at: "2026-10-26",
        },
      }),
      null,
    );
    const boundaries = county.find((x) => x.key === "Boundaries")!.text;
    expect(boundaries).toContain("county's mapped parcel");
    expect(boundaries).not.toContain("doesn't know");
    expect(county.find((x) => x.key === "Zoning")!.text).toContain("R1L-175");
    expect(
      verifyItems(site({ parcel: ring }), null).find((x) => x.key === "Boundaries")!.text,
    ).toContain("drawn in Havenland");
    expect(verifyItems(null, null).find((x) => x.key === "Boundaries")!.text).toContain(
      "no parcel outline",
    );
  });
});
