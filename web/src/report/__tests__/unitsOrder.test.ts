import { afterEach, describe, expect, it } from "vitest";
import { degF, feet, miles, setMetricFirst, squareFeet } from "../units";

describe("units order from Settings", () => {
  afterEach(() => setMetricFirst(false));
  it("shows US first by default and metric first when chosen", () => {
    expect(feet(1239)).toBe("4,065 ft (1,239 m)");
    setMetricFirst(true);
    expect(feet(1239)).toBe("1,239 m (4,065 ft)");
    expect(miles(10.6)).toBe("10.6 km (6.6 mi)");
    expect(degF(14)).toBe("14.0 °C (57 °F)");
    expect(squareFeet(162)).toBe("162 m² (1,744 ft²)");
  });
});
