import { describe, expect, it } from "vitest";
import { GLOSSARY, termFor } from "../glossary";

describe("glossary", () => {
  it("finds the term for a report row label or a fit check id", () => {
    expect(termFor("Flood zone")).toBe("flood_zone");
    expect(termFor("Hydrologic group")).toBe("hydrologic_group");
    expect(termFor("Capacity factor")).toBe("capacity_factor");
    expect(termFor("Seismic design category")).toBe("seismic_design_category");
    expect(termFor("septic")).toBe("septic_rating");
    expect(termFor("Elevation")).toBeNull();
  });

  it("every term has a plain sentence, and every link is the publisher's https page", () => {
    for (const t of Object.values(GLOSSARY)) {
      expect(t.definition.length).toBeGreaterThan(40);
      expect(t.definition).toMatch(/\.$/);
      if (t.link) expect(t.link.url).toMatch(/^https:\/\//);
    }
    expect(GLOSSARY.zoning.link).toBeNull();
  });
});
