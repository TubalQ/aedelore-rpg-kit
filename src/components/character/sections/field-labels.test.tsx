// @vitest-environment jsdom
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { CharacterDataSchema } from "@/lib/schemas/character";
import { BODY_PARTS } from "@/lib/domain/armor";
import { useLocaleStore } from "@/stores/locale-store";
import { tBodyPart, translate, type TranslationKey } from "@/lib/i18n";
import { RaceClassSection } from "./race-class";
import { DiceRoller } from "./dice-roller";
import { EquipmentArmor } from "./equipment-armor";

// A visible label names its field: a screen reader announces the field by it,
// and clicking the label focuses the field.

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  useLocaleStore.setState({ locale: "sv" });
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});

const render = (node: ReactNode) => act(async () => root.render(node));

/** The text of the labels tied to each form field, in document order. */
function fieldNames(): string[] {
  const fields = [...container.querySelectorAll<HTMLInputElement | HTMLSelectElement>("input, select")];
  return fields.map((f) => [...(f.labels ?? [])].map((l) => l.textContent).join(" "));
}

const data = CharacterDataSchema.parse({});
const sv = (key: TranslationKey) => translate(key, "sv");

describe("sheet field labels", () => {
  it("names the race, class and religion selects", async () => {
    await render(<RaceClassSection data={data} locked={false} onChange={() => {}} />);
    expect(fieldNames()).toEqual([sv("raceClass.race"), sv("raceClass.class"), sv("raceClass.religion")]);
  });

  it("names the dice roller's modifier, DC and dice fields", async () => {
    await render(<DiceRoller />);
    expect(fieldNames()).toEqual([sv("dice.modifier"), sv("dice.dc")]);
    const custom = [...container.querySelectorAll("button")].find((b) => b.textContent === sv("dice.custom"));
    await act(async () => custom?.click());
    expect(fieldNames()).toEqual([sv("dice.diceLabel")]);
    expect(container.querySelector("input")?.hasAttribute("aria-label")).toBe(false);
  });

  it("names each free-pick armour select by its body part", async () => {
    await render(<EquipmentArmor data={data} freePick onChange={() => {}} />);
    expect(fieldNames()).toEqual(BODY_PARTS.map((slot) => tBodyPart(slot, "sv")));
  });
});
