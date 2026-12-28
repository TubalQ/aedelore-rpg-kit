// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { CharacterDataSchema, type CharacterData } from "@/lib/schemas/character";
import { activeSystem } from "@/systems";
import { setSystem } from "@/systems/runtime";
import { useLocaleStore } from "@/stores/locale-store";
import { TopBandPotions } from "./top-band-potions";
import type { SheetUsePotion } from "@/hooks/useUsePotion";

// The band's potions: the class's potions with their counts, a
// class-only potion only for that class unless the character holds some,
// and the +/- buttons stop at 0 and at the potion's cap. A potion the class
// does not have can only fall: the server refuses a raise (potionNotForClass).
// Use drinks one through the server; it is grey with none left or at 0 HP, and
// a player in a campaign sees no +/- (only the DM sets the counts there).

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  useLocaleStore.setState({ locale: "sv" });
  setSystem({
    ...activeSystem,
    potions: {
      potions: [
        { id: "antidote", name: "Antidote", labelSv: "Motgift", effect: "Halts the poison.", effectSv: "Stoppar giftet.", start: 1, max: 0 },
        { id: "elixir", name: "Elixir", effect: "Restores 10 Arcana.", start: 0, classStart: [{ class: "Mage", count: 2 }], onlyClasses: ["Mage"], max: 2 },
      ],
    },
  });
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  setSystem(activeSystem);
});

const drunk: string[] = [];
const use: SheetUsePotion = { pending: false, use: async (id) => (drunk.push(id), true) };
function Band({ data, onChange = () => {}, countsReadOnly = false }: { data: CharacterData; onChange?: (p: Partial<CharacterData>) => void; countsReadOnly?: boolean }) {
  return <TopBandPotions data={data} onChange={onChange} use={use} countsReadOnly={countsReadOnly} />;
}

const rows = (): string[] => Array.from(container.querySelectorAll("li")).map((li) => li.textContent ?? "");
const button = (label: string): HTMLButtonElement => {
  const b = container.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`);
  if (!b) throw new Error(`no button ${label}`);
  return b;
};

describe("TopBandPotions", () => {
  it("lists the class's potions in the reader's language, and a class-only potion only for that class", async () => {
    const warrior = CharacterDataSchema.parse({ class: "Warrior", potions: { antidote: 1 } });
    await act(async () => root.render(<Band data={warrior} />));
    expect(rows()).toHaveLength(1);
    expect(rows()[0]).toContain("Motgift");
    expect(rows()[0]).toContain("Stoppar giftet.");

    const mage = CharacterDataSchema.parse({ class: "Mage", potions: { elixir: 2 } });
    await act(async () => root.render(<Band data={mage} />));
    expect(rows()).toHaveLength(2);
    expect(rows()[1]).toContain("Du bär så många du kan.");
  });

  it("shows a class-only potion a character of another class holds", async () => {
    const warrior = CharacterDataSchema.parse({ class: "Warrior", potions: { elixir: 1 } });
    await act(async () => root.render(<Band data={warrior} />));
    expect(rows()).toHaveLength(2);
  });

  it("saves the new count and stops at 0 and at the cap", async () => {
    const changes: Partial<CharacterData>[] = [];
    const mage = CharacterDataSchema.parse({ class: "Mage", potions: { antidote: 0, elixir: 1 } });
    await act(async () => root.render(<Band data={mage} onChange={(p) => changes.push(p)} />));
    expect(button("Minska Motgift").disabled).toBe(true);
    await act(async () => button("Öka Elixir").click());
    expect(changes).toEqual([{ potions: { antidote: 0, elixir: 2 } }]);

    const full = CharacterDataSchema.parse({ class: "Mage", potions: { elixir: 2 } });
    await act(async () => root.render(<Band data={full} onChange={(p) => changes.push(p)} />));
    expect(button("Öka Elixir").disabled).toBe(true);
  });

  it("offers no + for a held potion the class does not have, but lets the count fall", async () => {
    const changes: Partial<CharacterData>[] = [];
    const warrior = CharacterDataSchema.parse({ class: "Warrior", potions: { antidote: 1, elixir: 1 } });
    await act(async () => root.render(<Band data={warrior} onChange={(p) => changes.push(p)} />));
    expect(button("Öka Elixir").disabled).toBe(true);
    expect(button("Öka Motgift").disabled).toBe(false);
    expect(rows()[1]).toContain("Din klass kan inte bära fler.");
    expect(rows()[1]).not.toContain("högst 2");
    await act(async () => button("Minska Elixir").click());
    expect(changes).toEqual([{ potions: { antidote: 1, elixir: 0 } }]);

    const none = CharacterDataSchema.parse({ class: "", potions: { elixir: 1 } });
    await act(async () => root.render(<Band data={none} />));
    expect(button("Öka Elixir").disabled).toBe(true);
  });

  it("drinks with Use, greys it with none left or at 0 HP and says why", async () => {
    drunk.length = 0;
    const mage = CharacterDataSchema.parse({ class: "Mage", hp: 5, maxHp: 10, potions: { antidote: 0, elixir: 1 } });
    await act(async () => root.render(<Band data={mage} />));
    await act(async () => button("Använd Elixir").click());
    expect(drunk).toEqual(["elixir"]);
    const none = container.querySelector<HTMLButtonElement>('button[aria-label^="Använd Motgift:"]');
    expect(none?.disabled).toBe(true);
    expect(none?.title).toBe("Det finns inga kvar av Motgift.");

    const down = CharacterDataSchema.parse({ class: "Mage", hp: 0, maxHp: 10, potions: { elixir: 1 } });
    await act(async () => root.render(<Band data={down} />));
    const elixir = container.querySelector<HTMLButtonElement>('button[aria-label^="Använd Elixir:"]');
    expect(elixir?.disabled).toBe(true);
    expect(elixir?.title).toContain("0 HP");
    // A disabled button's title reaches neither the keyboard nor a touch screen: the band says it.
    expect(container.querySelector('[role="status"]')?.textContent).toContain("0 HP");

    await act(async () => root.render(<Band data={mage} />));
    expect(container.querySelector('[role="status"]')).toBeNull();
  });

  it("shows a player in a campaign no + or −, only Use, and says the DM sets the counts", async () => {
    const mage = CharacterDataSchema.parse({ class: "Mage", hp: 5, maxHp: 10, potions: { antidote: 1, elixir: 1 } });
    await act(async () => root.render(<Band data={mage} countsReadOnly />));
    expect(container.querySelector('button[aria-label="Öka Elixir"]')).toBeNull();
    expect(container.querySelector('button[aria-label="Minska Motgift"]')).toBeNull();
    expect(button("Använd Motgift").disabled).toBe(false);
    expect(container.textContent).toContain("I kampanjen ändrar DM:n antalen.");
  });
});
