import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const css = readFileSync(new URL("../index.css", import.meta.url), "utf-8");

/** The --color-* names set inside the first block that follows `selector`. */
function colors(selector: string): string[] {
  const at = css.indexOf(selector);
  expect(at, selector).toBeGreaterThanOrEqual(0);
  const open = css.indexOf("{", at);
  const close = css.indexOf("}", open);
  // Declarations only (`--color-x:`), not uses like `var(--color-ink)`.
  return [...css.slice(open, close).matchAll(/--color-[\w-]+(?=:)/g)].map((m) => m[0]).sort();
}

describe("the theme's colours", () => {
  const light = colors("@theme");
  it("are all given a dark value, for the system setting and the manual choice", () => {
    expect(colors(':root:not([data-theme="light"])')).toEqual(light);
    expect(colors(':root[data-theme="dark"]')).toEqual(light);
  });
  it("are all pinned back to light on paper (the report and the packet)", () => {
    expect(colors(".paper,")).toEqual(light);
  });
});
