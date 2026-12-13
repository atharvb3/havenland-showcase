import * as THREE from "three";
import { describe, expect, it } from "vitest";
import type { Block } from "../../api/types";
import { siteToDxf } from "../dxf";
import { buildProp } from "../props";
import {
  BARN,
  CISTERN_LITRES,
  GARDEN_BED_M2,
  GARDEN_PLOT,
  homesteadFootprint,
  TANK_LITRES,
} from "../sizes";
import { setbackChecks } from "../setbacks";
import { computeSystems } from "../systems";

const block = (type: Block["type"], x = 0, z = 0): Block => ({
  id: `${type}${x}${z}`,
  type,
  position: [x, 0, z],
  rotation_y: 0,
  scale: 1,
});

describe("homestead blocks", () => {
  it("are real sizes: a 40 × 30 ft barn, six 4 × 16 ft beds, 10,000 gal", () => {
    expect(BARN.width).toBeCloseTo(12.192, 3);
    expect(BARN.depth).toBeCloseTo(9.144, 3);
    expect(GARDEN_BED_M2).toBeCloseTo(6 * 1.2192 * 4.8768, 3);
    expect(CISTERN_LITRES).toBeCloseTo(37_854, 0);
    // Three beds across with four paths; two rows long with three.
    expect(GARDEN_PLOT.width).toBeCloseTo((3 * 4 + 4 * 3) * 0.3048, 6);
    expect(GARDEN_PLOT.depth).toBeCloseTo((2 * 16 + 3 * 3) * 0.3048, 6);
  });

  it("build as 3D props whose footprint matches their plan-view rectangle", () => {
    for (const type of ["barn", "garden", "cistern", "driveway"] as const) {
      const obj = buildProp(type, 7)!;
      expect(obj, type).not.toBeNull();
      const box = new THREE.Box3().setFromObject(obj);
      const foot = homesteadFootprint(type)!;
      // The slab, plot or strip: within 0.5 m of the footprint (a barn's roof overhangs it).
      expect(box.max.x - box.min.x).toBeGreaterThanOrEqual(2 * foot.halfW - 0.01);
      expect(box.max.x - box.min.x).toBeLessThanOrEqual(2 * foot.halfW + 1);
      expect(box.max.z - box.min.z).toBeLessThanOrEqual(2 * foot.halfD + 1);
      expect(box.min.y).toBeGreaterThanOrEqual(-1e-6);
    }
  });

  it("the driveway is a strip the layer can lay on the ground", () => {
    const strip = buildProp("driveway")!.getObjectByName("driveway") as THREE.Mesh;
    expect(strip.userData.drape).toBe(true);
    expect((strip.userData.base as Float32Array).length).toBe(
      (strip.geometry.attributes.position as THREE.BufferAttribute).count * 3,
    );
  });

  it("count in the systems: a barn's roof sheds rain, a cistern stores it, beds grow food", () => {
    const s = computeSystems({
      blocks: [block("barn"), block("cistern"), block("tank"), block("garden")],
      precipMmYear: 400,
      solarKwhYear: null,
    });
    const roof = (BARN.width + 2 * BARN.overhang) * (BARN.depth + 2 * BARN.overhang);
    expect(s.roofM2).toBeCloseTo(roof, 6);
    expect(s.harvestLYear).toBeGreaterThan(0);
    expect([s.tanks, s.cisterns]).toEqual([1, 1]);
    expect(s.storageL).toBeCloseTo(TANK_LITRES + CISTERN_LITRES, 3);
    expect(s.growingM2).toBeCloseTo(GARDEN_BED_M2, 6);
  });

  it("draw on the DXF site plan as their footprints, labelled", () => {
    const dxf = siteToDxf(
      [block("barn"), block("driveway", 0, 20), block("cistern", 15, 0)],
      null,
      "t",
    );
    expect(dxf).toContain("Barn");
    expect(dxf).toContain("Driveway");
    expect(dxf).toContain("Cistern (buried)");
  });
});

describe("a driveway and the septic system", () => {
  const septic = { ...block("septic"), rotation_y: 0 };
  it("fails when the driveway runs over the drain field", () => {
    // The field is 12 m behind the tank (local -z); a driveway along z through it.
    const over = setbackChecks({ blocks: [septic, block("driveway", 0, -12)] });
    const c = over.find((x) => x.id === "drive-septic0")!;
    expect([c.status, c.value]).toEqual(["fail", "crosses it"]);
    expect(c.rule).toMatch(/SepticSmart/);
  });
  it("passes, with the clearance, when it keeps off", () => {
    const clear = setbackChecks({ blocks: [septic, block("driveway", 20, 0)] });
    const c = clear.find((x) => x.id === "drive-septic0")!;
    expect(c.status).toBe("pass");
    expect(c.value).toMatch(/ft/);
  });
});
