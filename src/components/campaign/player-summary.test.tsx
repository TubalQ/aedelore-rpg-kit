// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { useLocaleStore } from "@/stores/locale-store";
import { PlayerSummary } from "./player-summary";

// What the character received showed the stored "weapon" and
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

describe("PlayerSummary", () => {
  it("names the received equipment's type and rarity in the player's language", async () => {
    useLocaleStore.setState({ locale: "sv" });
    const allEquipment = [
      { name: "Ember Blade", type: "weapon", rarity: "legendary", givenTo: undefined, sessionNumber: null },
      { name: "Old Cloak", type: "armor", rarity: "common", givenTo: undefined, sessionNumber: null },
      // Older free text is shown as it was typed.
      { name: "Odd Charm", type: "Amulett", rarity: "Mytisk", givenTo: undefined, sessionNumber: null },
    ];
    await act(async () => root.render(<PlayerSummary myCharacter={null} allItems={[]} allEquipment={allEquipment} />));
    const rows = [...container.querySelectorAll(".border-accent-green\\/40")].map((row) => [...row.querySelectorAll("span")].map((s) => s.textContent));
    expect(rows).toEqual([
      ["Ember Blade", "Vapen", "Legendarisk"],
      ["Old Cloak", "Rustning"],
      ["Odd Charm", "Amulett", "Mytisk"],
    ]);
  });
});
