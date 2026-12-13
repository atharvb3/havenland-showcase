import { describe, expect, it } from "vitest";
import type { WaterRight } from "../../api/types";
import { rightLine } from "../waterRights";

const right = (over: Partial<WaterRight>): WaterRight => ({
  number: "41H 15825 00",
  name: null,
  status: "Active",
  kind: "Statement Of Claim",
  priority: "1866-06-01",
  uses: "Irrigation · Sprinkler/Flood",
  source: null,
  flow_cfs: 59.03,
  volume_af: null,
  acres: 3187.8,
  link: null,
  miles: null,
  ...over,
});

describe("water right line", () => {
  it("lists what's known in order, flows under a cfs in gpm", () => {
    expect(rightLine(right({}))).toBe(
      "priority 1866-06-01 · Irrigation · Sprinkler/Flood · 59.03 cfs · 3,187.8 acres in the right · Statement Of Claim",
    );
    expect(rightLine(right({ flow_cfs: 0.07798, acres: null, kind: null, uses: null }))).toBe(
      "priority 1866-06-01 · 35 gpm (0.07798 cfs)",
    );
  });

  it("says when the priority is unknown and shows a status other than active", () => {
    const r = right({ priority: null, status: "Noi Pending", flow_cfs: null, acres: null });
    expect(rightLine(r)).toMatch(/^priority unknown · .* · Noi Pending$/);
  });
});
