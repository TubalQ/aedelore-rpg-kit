import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// The band's minus and plus buttons (bleed, weakened, the coins, potions)
// are at least 24 by 24 px with a mouse too (WCAG 2.5.8); touch screens get
// bigger ones.

const css = readFileSync("src/app/globals.css", "utf8");

describe("the band's small steppers", () => {
  it("are at least 24 px", () => {
    const rule = /^\.cs-mini-step \{ width: (\d+)px; height: (\d+)px;/m.exec(css);
    expect(rule).not.toBeNull();
    expect(Number(rule?.[1])).toBeGreaterThanOrEqual(24);
    expect(Number(rule?.[2])).toBeGreaterThanOrEqual(24);
  });
});
