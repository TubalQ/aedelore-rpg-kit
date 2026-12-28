// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getSystem, setSystem } from "@/systems/runtime";
import { CharacterDataSchema } from "@/lib/schemas/character";
import { attributeFieldId } from "@/lib/domain/attributes";
import { useLocaleStore } from "@/stores/locale-store";
import { RENAMED, withRenamedAttribute, type RenamedSystem } from "@/lib/domain/test-fixtures/renamed-attribute";
import { TransformsSection } from "./transforms";

// The transform section names a form's attributes from the game data, so
// it runs on the fixture where an attribute is renamed ("Brawn", sv "Kraft",
// short form "Brn"). The form sets it to 6.

const original = getSystem();
let r: RenamedSystem;
let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  r = withRenamedAttribute(original);
  setSystem(r.system);
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  setSystem(original);
  useLocaleStore.setState({ locale: "en" });
});

function render(active: string | null): void {
  const data = CharacterDataSchema.parse({
    class: r.shiftClass,
    hp: 20,
    maxHp: 20,
    transformState: { active, charges: 1, maxCharges: 1, originalData: {} },
  });
  act(() => root.render(<TransformsSection data={data} onChange={vi.fn()} />));
}

describe("TransformsSection", () => {
  it("names the active form's attributes by their label in the reader's language", () => {
    useLocaleStore.setState({ locale: "sv" });
    render("beast");
    const text = container.textContent ?? "";
    expect(text).toContain(`${RENAMED.attributeSv}: 6`);
    // No raw field id ("brawn_value" or "brawn") is shown.
    expect(text).not.toContain(attributeFieldId(RENAMED.attribute));
    expect(text).not.toContain(`${RENAMED.attribute.toLowerCase()}:`);
  });

  it("uses the English label in English", () => {
    render("beast");
    expect(container.textContent).toContain(`${RENAMED.attribute}: 6`);
  });

  it("shows a form card's short form as the data writes it, as the party overview does", () => {
    render(null);
    const text = container.textContent ?? "";
    expect(text).toContain(`${RENAMED.attributeAbbr} 6`);
    expect(text).not.toContain(RENAMED.attributeAbbr.toUpperCase());
  });

  it("shows a form's name in a further language, and saves the weapon's English name", () => {
    setSystem({ ...r.system, texts: { transforms: { es: { Beast: "Bestia", Claws: "Garras" } } } });
    useLocaleStore.setState({ locale: "es" });
    const onChange = vi.fn();
    const data = CharacterDataSchema.parse({ class: r.shiftClass, hp: 20, maxHp: 20, transformState: { active: null, charges: 1, maxCharges: 1, originalData: {} } });
    act(() => root.render(<TransformsSection data={data} onChange={onChange} />));
    expect(container.textContent).toContain("Bestia");
    const card = [...container.querySelectorAll("button")].find((b) => b.closest("div")?.textContent?.includes("Bestia"));
    act(() => card?.click());
    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ equippedWeapons: [expect.objectContaining({ name: "Claws" })] }));
    expect(JSON.stringify(onChange.mock.calls)).not.toMatch(/Bestia|Garras/);
  });
});
