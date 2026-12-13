import { describe, expect, it } from "vitest";
import type { ParcelSearch } from "../../api/types";
import { alsoIn, searchMiss } from "../searchMessage";

const r = (over: Partial<ParcelSearch>): ParcelSearch => ({
  record: null, lat: null, lon: null, searched: ["Colorado Public Parcels"], not_searched: [], ...over,
}); // prettier-ignore

describe("parcel-number search messages", () => {
  it("says a state can't be searched by number, not that the number is missing", () => {
    const m = searchMiss(r({ searched: [], not_searched: ["Texas StratMap"] }), "TX", "59160");
    expect(m).toContain("can be searched by number yet");
    expect(m).not.toContain("wasn't found");
  });
  it("names the county that holds the number when another was asked for", () => {
    const m = searchMiss(r({ elsewhere: ["Boulder"] }), "CO", "R0027773", "Park");
    expect(m).toContain("isn't a Park County parcel");
    expect(m).toContain("Boulder County");
  });
  it("says where else the number is after a find", () => {
    expect(alsoIn(r({ elsewhere: ["Park"] }))).toContain("also a parcel in Park County");
    expect(alsoIn(r({}))).toBe("");
  });
});

describe("naming other counties", () => {
  it("says nothing more when the county was named, and lists a long run briefly", () => {
    const many = r({ elsewhere: ["Cleburne", "Conway", "Izard", "Searcy", "Stone"] });
    expect(alsoIn(many, "Baxter")).toBe("");
    expect(alsoIn(many)).toContain("Cleburne County, Conway County, Izard County and 2 more");
  });
});
