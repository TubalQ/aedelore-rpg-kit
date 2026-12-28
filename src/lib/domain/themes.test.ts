import { describe, expect, it } from "vitest";
import { orderedPaletteIds, resolvePalettes } from "./themes";

// The palettes live in the game data only (the palettes kind and the
// system's seed), not in a copy in the code. A stored kind without palettes
// reads the seed's in the server loader (load.test.ts), so the browser, which
// holds no seed, gets them too.

describe("resolvePalettes", () => {
  it("keeps live palettes", () => {
    const live = { mine: { label: "Mine", description: "", colors: { "bg-base": "#000000" } } };
    expect(resolvePalettes(live)).toBe(live);
  });

  it("gives no palettes for a missing value", () => {
    expect(resolvePalettes(undefined)).toEqual({});
    expect(resolvePalettes(null)).toEqual({});
  });
});

// Jsonb keeps no key order, so the default palette is put first.
describe("orderedPaletteIds", () => {
  it("puts the default palette first and keeps the others' order", () => {
    expect(orderedPaletteIds({ dusk: {}, ember: {}, "dark-glass": {}, glacier: {} })).toEqual(["dark-glass", "dusk", "ember", "glacier"]);
  });

  it("keeps the order when there is no dark-glass, whose default is already first", () => {
    expect(orderedPaletteIds({ dusk: {}, ember: {} })).toEqual(["dusk", "ember"]);
  });
});
