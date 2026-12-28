import { describe, expect, it } from "vitest";
import { buildPalettes, paletteRows } from "./palettes-kind";

describe("paletteRows", () => {
  it("gives one row per palette with its id and empty fields where missing", () => {
    expect(paletteRows({ dusk: { label: "Dusk", colors: { "bg-base": "#000" } }, dawn: {} })).toEqual([
      { id: "dusk", label: "Dusk", description: "", descriptionSv: "", colors: { "bg-base": "#000" } },
      { id: "dawn", label: "", description: "", descriptionSv: "", colors: {} },
    ]);
  });
});

describe("buildPalettes", () => {
  it("keys the rows by id and keeps a Swedish description only when filled in", () => {
    const out = buildPalettes([
      { id: "dusk", label: "Dusk", description: "Dark", descriptionSv: " Mörk ", colors: { border: "#111" } },
      { id: "dawn", label: "Dawn", description: "", descriptionSv: "  " },
    ]);
    expect(out.problems).toEqual([]);
    expect(out.value).toEqual({
      dusk: { label: "Dusk", description: "Dark", descriptionSv: "Mörk", colors: { border: "#111" } },
      dawn: { label: "Dawn", description: "", colors: {} },
    });
  });

  it("reports an empty or repeated ID", () => {
    expect(buildPalettes([{ id: "" }, { id: "a" }, { id: "a" }]).problems).toEqual([
      "Palette 1 needs an ID.",
      'Palette "a" appears more than once.',
    ]);
  });

  it("gives back what it read", () => {
    const stored = { dusk: { label: "Dusk", description: "Dark", descriptionSv: "Mörk", colors: { border: "#111" } } };
    expect(buildPalettes(paletteRows(stored)).value).toEqual(stored);
  });
});
