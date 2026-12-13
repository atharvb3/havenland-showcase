import { describe, expect, it } from "vitest";
import type { Block } from "../../api/types";
import { septicParts } from "../septic";
import { buildingFootprint, buildingToLine, setbackChecks } from "../setbacks";
import { housePlan } from "../templates";

const block = (id: string, type: Block["type"], x: number, z: number, rot = 0): Block => ({
  id,
  type,
  position: [x, 0, z],
  rotation_y: rot,
  scale: 1,
});

describe("septic layout", () => {
  it("puts the field behind the tank, turning with the block", () => {
    expect(septicParts(0, 0, 0).field).toMatchObject({ x: 0, z: -12 });
    const turned = septicParts(10, 0, Math.PI / 2).field;
    expect(turned.x).toBeCloseTo(-2, 9); // behind is now west
    expect(turned.z).toBeCloseTo(0, 9);
  });
});

describe("setbacks", () => {
  it("measures a well against the septic tank and field", () => {
    // Septic at the origin: field spans z -21..-3. Well 20 m north of the field's far end.
    const checks = setbackChecks({
      blocks: [block("s", "septic", 0, 0), block("w", "well", 0, -41)],
    });
    const get = (id: string) => checks.find((c) => c.id === id)!;
    expect(get("well0-field0").status).toBe("fail"); // 20 m < 100 ft (30.5 m)
    expect(get("well0-field0").value).toBe("66 ft (20.0 m)");
    expect(get("well0-tank0").status).toBe("pass"); // ~40 m to the tank
  });

  it("checks uphill, field slope and the property line when it can", () => {
    const ground = (_x: number, z: number) => -0.05 * z; // rising north (z is south)
    const ring: [number, number][] = [
      [-50, -80],
      [50, -80],
      [50, 6],
      [-50, 6],
    ];
    const checks = setbackChecks({
      blocks: [block("s", "septic", 0, 0), block("w", "well", 0, -70)],
      boundary: ring,
      heightAt: ground,
    });
    const get = (id: string) => checks.find((c) => c.id === id)!;
    expect(get("well0-uphill0").status).toBe("pass");
    expect(get("field0-slope").value).toBe("5.0%");
    expect(get("well0-line").status).toBe("pass"); // 10 m to the north line
    expect(get("field0-line").status).toBe("pass"); // 9 m to the south line
  });

  it("keeps a drain field off a house", () => {
    const house = {
      ...block("h", "house", 0, -8),
      plan: { width: 10, depth: 8 },
    } as unknown as Block;
    const checks = setbackChecks({ blocks: [block("s", "septic", 0, 0), house] });
    expect(checks.find((c) => c.id === "field0-bldg0")!.status).toBe("fail"); // overlapping
  });

  it("fails a well or field outside the parcel, however far the line is", () => {
    const ring: [number, number][] = [
      [-10, -10],
      [10, -10],
      [10, 10],
      [-10, 10],
    ];
    const checks = setbackChecks({
      blocks: [block("s", "septic", 0, 0), block("w", "well", 200, 0)],
      boundary: ring,
    });
    expect(checks.find((c) => c.id === "well0-line")).toMatchObject({
      status: "fail",
      value: "outside the parcel",
    });
    expect(checks.find((c) => c.id === "field0-line")!.value).toBe("runs outside the parcel");
  });

  const house = (x: number, z: number, rot = 0) =>
    ({ ...block("h", "house", x, z, rot), plan: housePlan() }) as Block; // 10.2 x 8.2 m outside

  it("measures each building to the property line, from the outside face of its walls", () => {
    const ring: [number, number][] = [
      [-50, -50],
      [50, -50],
      [50, 50],
      [-50, 50],
    ];
    // A house 44 m east of centre: its east wall (outside face at 49.1 m) is 0.9 m from the line.
    const near = setbackChecks({ blocks: [house(44, 0)], boundary: ring });
    expect(near.find((c) => c.id === "bldg0-line")).toMatchObject({
      status: "fail",
      value: "3 ft (0.9 m)",
    });
    // 15 m clear: past the 10 ft minimum, but short of 50 ft, so the zoning's yards need checking.
    const mid = setbackChecks({ blocks: [house(29.9, 0)], boundary: ring });
    expect(mid.find((c) => c.id === "bldg0-line")!.status).toBe("watch");
    const far = setbackChecks({ blocks: [house(0, 0)], boundary: ring });
    expect(far.find((c) => c.id === "bldg0-line")!.status).toBe("pass");
    const out = setbackChecks({ blocks: [house(48, 0)], boundary: ring });
    expect(out.find((c) => c.id === "bldg0-line")!.value).toBe("outside the parcel");
    // The line it's measured along: from the east wall straight to the east line.
    const gap = buildingToLine(buildingFootprint(house(40, 0)), ring)!;
    expect(gap.from[0]).toBeCloseTo(45.1, 6);
    expect(gap.to[0]).toBeCloseTo(50, 6);
  });

  it("wants the septic tank between the building and its field", () => {
    // The field lies 12 m behind the tank (-z, north). A house to the south: tank first. Good.
    const good = setbackChecks({ blocks: [block("s", "septic", 0, 0), house(0, 15)] });
    expect(good.find((c) => c.id === "tank0-order")!.status).toBe("pass");
    // A house to the north: the sewer would cross the field to reach the tank.
    const bad = setbackChecks({ blocks: [block("s", "septic", 0, 0), house(0, -35)] });
    expect(bad.find((c) => c.id === "tank0-order")).toMatchObject({ status: "watch" });
    // Turning the septic block round fixes it.
    const turned = setbackChecks({ blocks: [block("s", "septic", 0, 0, Math.PI), house(0, -35)] });
    expect(turned.find((c) => c.id === "tank0-order")!.status).toBe("pass");
  });

  it("puts a very limited soil rating ahead of the septic distances", () => {
    const blocks = [block("s", "septic", 0, 0), block("w", "well", 0, -70)];
    const checks = setbackChecks({ blocks, septicRating: "Very limited" });
    expect(checks.find((c) => c.id === "septic-soil")).toMatchObject({
      status: "fail",
      value: "Very limited",
    });
    expect(checks.findIndex((c) => c.id === "septic-soil")).toBeLessThan(
      checks.findIndex((c) => c.id === "field0-bldg0") === -1
        ? checks.length
        : checks.findIndex((c) => c.id === "field0-bldg0"),
    );
    expect(
      setbackChecks({ blocks, septicRating: "Somewhat limited" }).find(
        (c) => c.id === "septic-soil",
      )!.status,
    ).toBe("watch");
    expect(setbackChecks({ blocks }).some((c) => c.id === "septic-soil")).toBe(false);
  });
});
