import { readFileSync, writeFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { TEMPLATES } from "../templates";

// The API validates plans in Python (api/app/plans.py). This fixture carries the web app's
// templates to api/tests/test_plans.py so both validators are checked against the same plans.
// Regenerate with: UPDATE_FIXTURES=1 npx vitest run
const FIXTURE = new URL("../../../../api/tests/fixtures/plan_templates.json", import.meta.url);

describe("plan templates fixture", () => {
  const current = JSON.stringify(
    Object.fromEntries(Object.entries(TEMPLATES).map(([k, make]) => [k, make()])),
    null,
    2,
  );
  it("matches the web templates", () => {
    if (process.env.UPDATE_FIXTURES) writeFileSync(FIXTURE, current + "\n");
    expect(readFileSync(FIXTURE, "utf-8").trim()).toBe(current);
  });
});
