import { describe, expect, it } from "vitest";
import { areaRecord, coverageText, inUS, keeper, mergeSources, parcelTitle } from "./source";

describe("parcelTitle", () => {
  it("names the county, or the state where parcels are kept by town", () => {
    expect(parcelTitle({ county: "Gallatin", state: "MT", parcel_id: "0612" })).toBe(
      "Gallatin County parcel 0612",
    );
    expect(parcelTitle({ county: null, state: "VT", parcel_id: "660-209-10781" })).toBe(
      "Vermont parcel 660-209-10781",
    );
    expect(parcelTitle({ county: null, state: "ZZ", parcel_id: null })).toBe(
      "ZZ parcel (no number)",
    );
  });
});

describe("mergeSources", () => {
  const base = {
    county: "Baxter",
    state: "AR",
    legal: null,
    zoning: null,
    source: "Arkansas GIS Office statewide parcels",
    retrieved_at: "2026-10-26T02:00:00+00:00",
  };
  it("adds up the parcels and keeps what they share", () => {
    const m = mergeSources(
      { ...base, parcel_id: "001-07601-010", acres_assessor: 9.81, land_use: "Residential" },
      {
        ...base,
        parcel_id: "001-07601-011",
        acres_assessor: 7.69,
        land_use: "Agricultural",
        retrieved_at: "2026-10-26T03:00:00+00:00",
      },
    );
    expect(m.parcel_id).toBe("001-07601-010 + 001-07601-011");
    expect(m.acres_assessor).toBe(17.5);
    expect(m.county).toBe("Baxter");
    expect(m.land_use).toBeNull(); // they differ: neither is the whole's
    expect(m.source).toBe(base.source);
    expect(m.retrieved_at).toBe("2026-10-26T03:00:00+00:00");
  });
  it("leaves the total unknown when either acreage is", () => {
    const m = mergeSources(
      { ...base, parcel_id: "a", acres_assessor: 5 },
      { ...base, parcel_id: "b", acres_assessor: null },
    );
    expect(m.acres_assessor).toBeNull();
  });
});

describe("records abroad", () => {
  const fr = { county: "Chamberet", state: "", country: "FR", parcel_id: "19036000CR0046" };
  it("are titled by municipality and country, and kept by the cadastre", () => {
    expect(parcelTitle(fr)).toBe("Chamberet, France parcel 19036000CR0046");
    expect(parcelTitle({ ...fr, county: null })).toBe("France parcel 19036000CR0046");
    expect([inUS(fr), keeper(fr), areaRecord(fr)]).toEqual([
      false,
      "the cadastre",
      "the land register",
    ]);
  });
  it("saved before countries existed are US records", () => {
    expect([inUS({}), keeper({}), areaRecord({})]).toEqual([
      true,
      "the county",
      "the assessor's roll",
    ]);
  });
  it("group the coverage list: states, then counties by state, then abroad", () => {
    const text = coverageText([
      { covers: "Montana", state: "MT" },
      { covers: "Mohave County, AZ", state: "AZ" },
      { covers: "Idaho (13 participating counties)", state: "ID" },
      { covers: "France", state: "", country: "FR" },
      { covers: "Queensland, Australia", state: "QLD", country: "AU" },
    ]);
    expect(text).toBe(
      "the US (Idaho, Montana, counties in AZ); abroad, France, Queensland, Australia",
    );
  });
});
