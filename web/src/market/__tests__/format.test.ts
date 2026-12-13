import { describe, expect, it } from "vitest";
import type { Person } from "../../api/types";
import {
  acres,
  perAcre,
  personLine,
  price,
  progress,
  shortPrice,
  signedDays,
  signedUsd,
} from "../format";

const person = (over: Partial<Person>): Person => ({
  id: "x",
  name: "X",
  type: "regular",
  state: null,
  area: null,
  about: null,
  interests: [],
  trades: [],
  brokerage: null,
  licence: null,
  licence_state: null,
  email: null,
  phone: null,
  website: null,
  joined: "2026-10-31",
  listings: 0,
  example: false,
  ...over,
});

describe("market formatting", () => {
  it("prices, per acre only with both numbers", () => {
    expect(price(129000)).toBe("$129,000");
    expect(price(null)).toBe("Price on request");
    expect(perAcre({ price_usd: 129000, acres: 36 })).toBe("$3,583 an acre");
    expect(perAcre({ price_usd: null, acres: 36 })).toBeNull();
    expect(perAcre({ price_usd: 5, acres: null })).toBeNull();
    expect(acres(1)).toBe("1 acre");
    expect(acres(5.25)).toBe("5.25 acres");
    expect(acres(null)).toBeNull();
  });

  it("says what each kind of person does", () => {
    expect(personLine(person({ type: "builder", trades: ["Septic", "Wells"] }))).toBe(
      "Septic · Wells",
    );
    expect(personLine(person({ type: "agent", brokerage: "Valley Realty" }))).toBe(
      "Agent with Valley Realty",
    );
    expect(personLine(person({ interests: ["buying", "building"] }))).toBe(
      "Here for buying, building",
    );
    expect(
      personLine(
        person({ type: "designer", discipline: "architect", firm: "A+B", trades: ["ADUs"] }),
      ),
    ).toBe("Architect with A+B · ADUs");
    // A firm that is the person's own name isn't said twice.
    expect(personLine(person({ type: "designer", name: "Studio", firm: "Studio" }))).toBe(
      "Building designer",
    );
    expect(
      personLine(
        person({ type: "supplier", firm: "Pine Yard", trades: ["Lumber"], delivers: true }),
      ),
    ).toBe("Pine Yard · Lumber · delivers");
    expect(personLine(person({ type: "supplier" }))).toBe("Supplier");
  });
});

describe("map pin prices", () => {
  it("are short", () => {
    expect(shortPrice(129000)).toBe("$129k");
    expect(shortPrice(74500)).toBe("$75k");
    expect(shortPrice(1200000)).toBe("$1.2M");
    expect(shortPrice(2000000)).toBe("$2M");
    expect(shortPrice(850)).toBe("$850");
  });
});

describe("change orders", () => {
  it("sign money and days", () => {
    expect(signedUsd(9400)).toBe("+$9,400");
    expect(signedUsd(-6000)).toBe("−$6,000");
    expect(signedUsd(0)).toBe("$0");
    expect(signedDays(5)).toBe("+5 days");
    expect(signedDays(-1)).toBe("−1 day");
    expect(signedDays(0)).toBeNull();
  });
});

describe("progress", () => {
  it("counts done stages of all stages", () => {
    const s = (status: string) => ({ status });
    expect(progress([s("done"), s("under_way"), s("not_started"), s("done")])).toEqual({
      done: 2,
      total: 4,
    });
    expect(progress([])).toEqual({ done: 0, total: 0 });
  });
});
