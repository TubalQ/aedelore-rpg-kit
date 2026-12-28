// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { useLocaleStore } from "@/stores/locale-store";
import { DmEquipmentSchema, type DmEquipment } from "@/lib/schemas/character";
import { DmGiveEquipmentForm } from "./dm-give-equipment-form";

// Every field of the DM's equipment form has an accessible name: the visible
// heading above it as a linked label, or an aria-label where none is shown.

let container: HTMLDivElement;
let root: Root;

// One entry in each list so its row-level fields are rendered too.
async function render(type: DmEquipment["type"]): Promise<void> {
  const initial = DmEquipmentSchema.parse({
    name: "Pjäs",
    type,
    bonuses: [{ stat: "Strength", value: 1 }],
    advantage: "+1 Strength",
    disadvantage: "-1 Stl",
  });
  await act(async () => root.render(<DmGiveEquipmentForm key={type} onGive={() => {}} isPending={false} initial={initial} startOpen />));
}

function nameOf(el: Element): string {
  const aria = el.getAttribute("aria-label");
  if (aria) return aria;
  const label = el.id ? container.querySelector(`label[for="${CSS.escape(el.id)}"]`) : null;
  return label?.textContent ?? "";
}
const unnamed = (): string[] =>
  Array.from(container.querySelectorAll("input, select, textarea")).filter((el) => !nameOf(el)).map((el) => el.outerHTML.slice(0, 80));
const rowSelects = (): string[] =>
  Array.from(container.querySelectorAll("select")).map(nameOf).filter((n) => ["Advantage", "Disadvantage", "Bonuses"].includes(n));
const names = (): string[] => Array.from(container.querySelectorAll("input, select, textarea")).map(nameOf);

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  useLocaleStore.setState({ locale: "en" });
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});

describe("DmGiveEquipmentForm field names", () => {
  it("names every weapon field, with range by its label and not its placeholder", async () => {
    await render("weapon");
    expect(unnamed()).toEqual([]);
    expect(names()).toEqual(expect.arrayContaining(["Type", "Rarity", "Base weapon", "Damage", "ATK", "Range", "Break"]));
    expect(names()).not.toContain("1 / 20:40");
    expect(rowSelects()).toEqual(["Advantage", "Bonuses"]);
  });

  it("names every armor and shield field", async () => {
    await render("armor");
    expect(unnamed()).toEqual([]);
    expect(names()).toEqual(expect.arrayContaining(["Base armor", "Body part", "AC", "HP"]));
    expect(rowSelects()).toEqual(["Disadvantage", "Bonuses"]);
    await render("shield");
    expect(unnamed()).toEqual([]);
    expect(names()).toContain("Base shield");
    expect(names()).not.toContain("Base armor");
    expect(names()).not.toContain("Body part");
  });
});
