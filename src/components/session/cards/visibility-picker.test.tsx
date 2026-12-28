// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Holders } from "@/lib/session/give";
import type { Visibility } from "@/lib/session/visibility";
import { useLocaleStore } from "@/stores/locale-store";
import { VisibilityPicker } from "./visibility-picker";
import { VisibilityRosterProvider } from "./visibility-roster";

// Who sees a card is set in the web as everyone, the DM only or chosen
// characters from the campaign, stored as names plus their ids. The chip says
// who sees it (a list used to be labelled "Players see"), and choosing the DM
// only keeps the chosen characters, so choosing characters again gives the
// card back to them.

const aria = { id: 1, name: "Aria" };
const bo = { id: 2, name: "Bo" };

let container: HTMLDivElement;
let root: Root;
/** The card's stored visibility, which every change writes, as the cards do with onUpdate. */
let card: Visibility;
let writes: number;

let props: { holders?: Holders; disabled?: boolean } = {};

async function render(opts: { holders?: Holders; disabled?: boolean } = props): Promise<void> {
  props = opts;
  await act(async () =>
    root.render(
      <VisibilityRosterProvider characters={[aria, bo]}>
        <VisibilityPicker
          value={card}
          holders={opts.holders}
          disabled={opts.disabled ?? false}
          onChange={(next) => {
            writes++;
            card = next;
          }}
        />
      </VisibilityRosterProvider>,
    ),
  );
}

const chip = (): HTMLButtonElement => container.querySelector<HTMLButtonElement>("button[aria-haspopup=dialog]")!;
const dialog = (): HTMLElement | null => container.querySelector<HTMLElement>("[role=dialog]");
const button = (text: string): HTMLButtonElement => {
  const found = Array.from(container.querySelectorAll<HTMLButtonElement>("[role=dialog] button")).find((b) => b.textContent === text);
  if (!found) throw new Error(`no button ${text}`);
  return found;
};
const box = (name: string): HTMLInputElement => {
  const label = Array.from(container.querySelectorAll("[role=dialog] label")).find((l) => l.querySelector("span")?.textContent === name);
  if (!label) throw new Error(`no box for ${name}`);
  return label.querySelector("input")!;
};

/** A click, then the card drawn again with what it wrote. */
async function click(el: HTMLElement): Promise<void> {
  await act(async () => el.click());
  await render();
}

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  useLocaleStore.setState({ locale: "en" });
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  writes = 0;
  props = {};
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});

describe("VisibilityPicker", () => {
  it("says who sees the card: everyone, the DM and the chosen characters, or the DM only", async () => {
    card = { visibleTo: ["Aria", "Bo"], visibleToRefs: [aria, bo] };
    await render();
    expect(chip().textContent).toBe("DM and Aria, Bo");
    card = { visibleTo: "all", visibleToRefs: [] };
    await render();
    expect(chip().textContent).toBe("Players see");
    card = { visibleTo: "dm", visibleToRefs: [aria] };
    await render();
    expect(chip().textContent).toBe("DM only");
  });

  it("names the holder of an item hidden from the other players", async () => {
    card = { visibleTo: "dm", visibleToRefs: [] };
    await render({ holders: { givenTo: ["Bo"], givenToRefs: [bo] } });
    expect(chip().textContent).toBe("DM and Bo");
  });

  it("shows a card to chosen characters from the campaign, stored as their names and ids", async () => {
    card = { visibleTo: "all", visibleToRefs: [] };
    await render();
    await click(chip());
    await click(button("Chosen characters"));
    // Nobody chosen yet: hidden from every player, and the list stays open.
    expect(card).toEqual({ visibleTo: "dm", visibleToRefs: [] });
    expect(box("Aria").checked).toBe(false);
    await click(box("Aria"));
    expect(card).toEqual({ visibleTo: ["Aria"], visibleToRefs: [aria] });
    await click(box("Bo"));
    expect(card).toEqual({ visibleTo: ["Aria", "Bo"], visibleToRefs: [aria, bo] });
    expect(chip().textContent).toBe("DM and Aria, Bo");
    await click(box("Aria"));
    await click(box("Bo"));
    expect(card).toEqual({ visibleTo: "dm", visibleToRefs: [] });
    expect(box("Aria")).toBeTruthy();
    await click(button("Done"));
    expect(dialog()).toBeNull();
  });

  it("keeps the chosen characters while the card is the DM's only, and gives it back to them", async () => {
    card = { visibleTo: ["Aria"], visibleToRefs: [aria] };
    await render();
    await click(chip());
    expect(box("Aria").checked).toBe(true);
    await click(button("DM only"));
    expect(card).toEqual({ visibleTo: "dm", visibleToRefs: [aria] });
    expect(dialog()).toBeNull();
    await click(chip());
    await click(button("Chosen characters"));
    expect(card).toEqual({ visibleTo: ["Aria"], visibleToRefs: [aria] });
    expect(box("Aria").checked).toBe(true);
    expect(box("Bo").checked).toBe(false);
  });

  it("shows a card to everyone and closes, and writes nothing when the choice is the same", async () => {
    card = { visibleTo: ["Aria"], visibleToRefs: [aria] };
    await render();
    await click(chip());
    await click(button("Everyone"));
    // The chosen ids stay, so that choosing characters again gives it back to them.
    expect(card).toEqual({ visibleTo: "all", visibleToRefs: [aria] });
    expect(dialog()).toBeNull();
    await click(chip());
    await click(button("Everyone"));
    expect(writes).toBe(1);
    await click(chip());
    await click(button("Chosen characters"));
    expect(card).toEqual({ visibleTo: ["Aria"], visibleToRefs: [aria] });
    expect(box("Aria").checked).toBe(true);
  });

  it("ticks the holder of an item, who sees it whatever is chosen, and does not let it be unticked", async () => {
    card = { visibleTo: ["Aria"], visibleToRefs: [aria] };
    await render({ holders: { givenTo: ["Bo"], givenToRefs: [bo] } });
    await click(chip());
    expect(box("Bo").checked).toBe(true);
    expect(box("Bo").disabled).toBe(true);
    expect(chip().textContent).toBe("DM and Aria, Bo");
  });

  it("lists a name that is no character in the campaign, so that it can be unticked", async () => {
    card = { visibleTo: ["Aria", "Ghost"], visibleToRefs: [aria] };
    await render();
    await click(chip());
    expect(dialog()!.textContent).toContain("Not in the campaign");
    await click(box("Ghost"));
    expect(card).toEqual({ visibleTo: ["Aria"], visibleToRefs: [aria] });
  });

  // That Escape leaves a panel the card is in open: visibility-picker-in-panel.test.tsx.
  it("closes on Escape and gives focus back to the chip", async () => {
    card = { visibleTo: "all", visibleToRefs: [] };
    await render();
    chip().focus();
    await click(chip());
    await act(async () => {
      button("Everyone").dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    expect(dialog()).toBeNull();
    expect(document.activeElement).toBe(chip());
    expect(writes).toBe(0);
  });

  it("cannot be changed in a locked session", async () => {
    card = { visibleTo: "all", visibleToRefs: [] };
    await render({ disabled: true });
    expect(chip().disabled).toBe(true);
  });
});
