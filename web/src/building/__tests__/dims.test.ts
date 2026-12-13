import { describe, expect, it } from "vitest";
import { ftIn, markPoint, planDimChains } from "../dims";
import { TEMPLATES } from "../templates";

describe("dimension chains", () => {
  const plan = TEMPLATES.house(); // 10 x 8 m to the centrelines
  const chains = planDimChains(plan);
  const find = (side: string, kind: string) =>
    chains.find((c) => c.side === side && c.kind === kind);

  it("runs the overall size to the outside faces, on the south and east", () => {
    expect(find("s", "overall")!.stops).toEqual([-0.1, 10.1]);
    expect(find("e", "overall")!.stops).toEqual([-0.1, 8.1]);
    expect(find("n", "overall")).toBeUndefined();
  });

  it("chains interior wall centrelines and door and window centrelines", () => {
    // Vertical partitions at x = 4 and 6; horizontal ones at y = 2.5, 3.5 and 4 (east side).
    expect(find("s", "walls")!.stops).toEqual([-0.1, 4, 6, 10.1]);
    expect(find("e", "walls")!.stops).toEqual([-0.1, 2.5, 3.5, 4, 8.1]);
    // North wall: the kitchen window (1.0-2.8 m) and bedroom 2's (7.4-8.8 m).
    expect(find("n", "openings")!.stops).toEqual([-0.1, 1.9, 8.1, 10.1]);
    // Levels count out from the wall: openings, then walls, then overall.
    expect(["openings", "walls", "overall"].map((k) => find("s", k)!.level)).toEqual([1, 2, 3]);
  });

  it("puts marks just outside the wall, and writes feet and inches", () => {
    const [x, y] = markPoint(plan, "kn")!; // the kitchen's north window
    expect(x).toBeCloseTo(1.9, 9);
    expect(y).toBeCloseTo(-0.55, 9);
    expect(ftIn(10.2)).toBe("33′-6″");
    expect(ftIn(3.85)).toBe("12′-8″");
    expect(ftIn(0.2)).toBe("8″");
  });
});
