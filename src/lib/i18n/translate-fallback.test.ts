import { afterEach, describe, expect, it, vi } from "vitest";

// A language's dictionary may lack texts: what it lacks shows in English
// as the site has it, never in Swedish.
vi.mock("./es", () => ({ es: { "common.save": "Guardar" } }));

const { translate } = await import("./index");
const { setUiOverrides } = await import("./overrides");

afterEach(() => setUiOverrides({}));

describe("translate in a language that lacks texts", () => {
  it("shows its own text where it has one and the English where not", () => {
    expect(translate("common.save", "es")).toBe("Guardar");
    expect(translate("common.cancel", "es")).toBe("Cancel");
  });

  it("puts the admin's text in the language first, and takes the admin's English text for a missing one", () => {
    setUiOverrides({ es: { "common.save": "Salvar" }, en: { "common.save": "Keep", "common.cancel": "Never mind" }, sv: { "common.cancel": "Strunta i det" } });
    expect(translate("common.save", "es")).toBe("Salvar");
    expect(translate("common.cancel", "es")).toBe("Never mind");
    expect(translate("common.cancel", "sv")).toBe("Strunta i det");
  });
});
