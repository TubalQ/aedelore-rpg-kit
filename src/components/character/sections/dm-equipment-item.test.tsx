// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { CharacterDataSchema } from "@/lib/schemas/character";
import { dmWornView } from "@/lib/character/dm-equipment";
import { getSystem, setSystem } from "@/systems/runtime";
import { useLocaleStore } from "@/stores/locale-store";
import { DmEquipmentItem } from "./dm-equipment-item";

// The DM's gifts on the player's sheet showed the stored "weapon" and
// "legendary" to Swedish players too.

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  useLocaleStore.setState({ locale: "en" });
});

describe("DmEquipmentItem", () => {
  it("shows what a shield from the game data makes harder in a further language", async () => {
    const original = getSystem();
    setSystem({ ...original, texts: { armor: { es: { "Dexterity checks": "Pruebas de Destreza" } } } });
    useLocaleStore.setState({ locale: "es" });
    const data = CharacterDataSchema.parse({ dmEquipment: [{ name: "Wall", type: "shield", disadvantage: "Dexterity checks" }] });
    await act(async () => root.render(<DmEquipmentItem data={data} index={0} worn={dmWornView(data)} isOpen onToggle={() => {}} onChange={() => {}} />));
    expect(container.textContent).toContain("Desventaja: Pruebas de Destreza");
    setSystem(original);
  });

  it("names the piece's type and rarity in the player's language", async () => {
    useLocaleStore.setState({ locale: "sv" });
    const data = CharacterDataSchema.parse({ dmEquipment: [{ name: "Ember Blade", type: "weapon", rarity: "legendary" }] });
    await act(async () =>
      root.render(<DmEquipmentItem data={data} index={0} worn={dmWornView(data)} isOpen={false} onToggle={() => {}} onChange={() => {}} />),
    );
    expect([...container.querySelectorAll("button span")].map((s) => s.textContent)).toEqual(["Ember Blade", "Vapen", "Legendarisk"]);
  });

  it("names the values in the player's language", async () => {
    useLocaleStore.setState({ locale: "sv" });
    const data = CharacterDataSchema.parse({ dmEquipment: [{ name: "Ember Blade", type: "weapon", damage: "1d8", atkBonus: "2", ac: 1, hp: 3, maxHp: 5, advantage: "Fire" }] });
    await act(async () => root.render(<DmEquipmentItem data={data} index={0} worn={dmWornView(data)} isOpen onToggle={() => {}} onChange={() => {}} />));
    for (const label of ["Skada: 1d8", "ATK: +2", "AC: +1", "HP: 3/5", "Fördel: Fire"]) expect(container.textContent).toContain(label);
    expect(container.textContent).not.toMatch(/DMG|Adv:/);
  });
});

