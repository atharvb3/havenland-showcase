import { describe, expect, it } from "vitest";
import type { Block } from "../../api/types";
import { housePlan } from "../../building/templates";
import { exportNames } from "../export";

const block = (id: string, type: Block["type"], extra: Partial<Block> = {}): Block => ({
  id,
  type,
  position: [0, 0, 0],
  rotation_y: 0,
  scale: 1,
  ...extra,
});

describe("GLB node names", () => {
  it("names buildings by their plan and numbers repeated kinds", () => {
    const plan = { ...housePlan(), name: "Two-bedroom house" };
    const names = exportNames([
      block("h", "house", { plan }),
      block("t1", "tank"),
      block("t2", "tank"),
      block("w", "well"),
      block("s", "solar_row", { kw: 6 }),
    ]);
    expect(names.get("h")).toBe("Two-bedroom house");
    expect(names.get("t1")).toBe("Water tank 1");
    expect(names.get("t2")).toBe("Water tank 2");
    expect(names.get("w")).toBe("Well");
    expect(names.get("s")).toBe("Solar row 6 kW");
  });
});
