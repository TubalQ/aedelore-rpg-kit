// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { useLocaleStore } from "@/stores/locale-store";
import { PlayerSessionGains } from "./player-session-gains";

// The player's session card showed the stored "weapon" and "legendary"
// to Swedish players too, and an enchanted find got no colour.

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

const equipment = [
  { name: "Ember Blade", type: "weapon", description: "", rarity: "legendary" },
  { name: "Warded Ring", type: "misc", description: "", rarity: "enchanted" },
  { name: "Old Cloak", type: "armor", description: "", rarity: "common" },
];

async function show(): Promise<void> {
  await act(async () =>
    root.render(<PlayerSessionGains items={[]} equipment={equipment} turningPoints={[]} followUp="" eventLog={[]} hasRewards />),
  );
}

/** Each find's row as its texts: name, rarity (unless common), type. */
const rows = (): string[][] =>
  [...container.querySelectorAll("section > div > div")].map((row) => [...row.querySelectorAll("span")].map((s) => s.textContent ?? ""));

describe("PlayerSessionGains", () => {
  it("names type and rarity in the player's language", async () => {
    useLocaleStore.setState({ locale: "sv" });
    await show();
    expect(rows()).toEqual([
      ["Ember Blade", "Legendarisk", "Vapen"],
      ["Warded Ring", "Förtrollad", "Övrigt"],
      ["Old Cloak", "Rustning"],
    ]);
  });

  it("colours an enchanted find like the step below rare", async () => {
    await show();
    const name = [...container.querySelectorAll("span")].find((s) => s.textContent === "Warded Ring");
    expect(name?.className).toContain("text-accent-green");
  });
});
