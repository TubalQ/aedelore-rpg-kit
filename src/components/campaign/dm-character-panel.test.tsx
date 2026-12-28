// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CharacterDataSchema } from "@/lib/schemas/character";
import { useLocaleStore } from "@/stores/locale-store";
import { getSystem, setSystem } from "@/systems/runtime";
import { VOID_STAGES } from "@/lib/domain/test-fixtures/void-stages";
import { tAttr, translate } from "@/lib/i18n";
import { DmCharacterPanel } from "./dm-character-panel";

// The DM's party panel: the first character opens with its controls, and
// the name field is among them (inside a campaign only the DM renames).
// What the DM has typed in the quick actions survives folding the row.

let container: HTMLDivElement;
let root: Root;
const original = getSystem();

// Bo holds two points past its free points and the one point its XP bought.
const FREE = original.attributes.freePointsTotal;
const XP_PER_POINT = original.attributes.xpPerPoint ?? 10;
const BO_POINTS = FREE + 1 + 2;
const boAttributes = Object.fromEntries(
  original.attributes.attributeNames.map((n, i, all) => [n, Math.floor(BO_POINTS / all.length) + (i < BO_POINTS % all.length ? 1 : 0)]),
);

const CHARACTERS = [
  { id: 7, name: "Mira", playerName: "P1", playerId: "p1", xp: 10, xpSpent: 0, raceClassLocked: false, attributesLocked: false, abilitiesLocked: false, data: CharacterDataSchema.parse({ hp: 5, maxHp: 10, voidCorruption: VOID_STAGES.length }) },
  { id: 8, name: "Bo", playerName: "P2", playerId: "p2", xp: XP_PER_POINT, xpSpent: XP_PER_POINT, raceClassLocked: true, attributesLocked: false, abilitiesLocked: false, data: CharacterDataSchema.parse({ attributes: boAttributes }) },
];

beforeEach(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  useLocaleStore.setState({ locale: "en" });
  setSystem({ ...original, voidCorruption: { stages: VOID_STAGES } });
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(CHARACTERS), { status: 200 })));
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () =>
    root.render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <DmCharacterPanel campaignId={5} />
      </QueryClientProvider>,
    ),
  );
  for (let i = 0; i < 5; i++) await act(() => new Promise((r) => setTimeout(r, 5)));
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
  setSystem(original);
});

describe("DmCharacterPanel", () => {
  it("shows the name field and the other controls for the open character", async () => {
    const label = Array.from(container.querySelectorAll("label")).find((l) => l.textContent === "Character name")!;
    expect(container.querySelector<HTMLInputElement>(`#${CSS.escape(label.htmlFor)}`)?.value).toBe("Mira");
    const buttons = Array.from(container.querySelectorAll("button")).map((b) => b.textContent?.trim());
    expect(buttons).toContain("+ XP");
    expect(buttons).toContain("Rename");
    expect(container.querySelectorAll('button[aria-pressed]')).toHaveLength(3);
  });

  it("tells assistive tech which row is open and what it controls", async () => {
    const row = (name: string) => Array.from(container.querySelectorAll<HTMLButtonElement>("button[aria-expanded]")).find((b) => b.textContent?.includes(name))!;
    expect(row("Mira").getAttribute("aria-expanded")).toBe("true");
    expect(row("Bo").getAttribute("aria-expanded")).toBe("false");
    expect(container.querySelector(`#${row("Mira").getAttribute("aria-controls")}`)).not.toBeNull();
    await act(async () => row("Bo").click());
    expect(row("Mira").getAttribute("aria-expanded")).toBe("false");
    expect(row("Bo").getAttribute("aria-expanded")).toBe("true");
  });

  it("opens another character's controls with its own name", async () => {
    const row = Array.from(container.querySelectorAll("button")).find((b) => b.textContent?.includes("Bo"))!;
    await act(async () => row.click());
    const inputs = Array.from(container.querySelectorAll<HTMLInputElement>('input[type="text"]')).map((i) => i.value);
    expect(inputs).toContain("Bo");
    expect(inputs).not.toContain("Mira");
  });

  it("has one item form, and folding the row keeps a half written item and the XP step", async () => {
    const itemField = () => container.querySelector<HTMLInputElement>('input[aria-label="Name..."]');
    const xpField = () => container.querySelector<HTMLInputElement>('input[aria-label="XP amount"]');
    expect(container.querySelectorAll('input[aria-label="Name..."]')).toHaveLength(1);
    expect(Array.from(container.querySelectorAll("button")).filter((b) => b.textContent?.trim() === "Give item")).toHaveLength(1);

    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    await act(async () => {
      set.call(itemField(), "Silver key");
      itemField()!.dispatchEvent(new Event("input", { bubbles: true }));
      set.call(xpField(), "25");
      xpField()!.dispatchEvent(new Event("input", { bubbles: true }));
    });

    const miraRow = () => Array.from(container.querySelectorAll("button")).find((b) => b.textContent?.includes("Mira"))!;
    await act(async () => miraRow().click());
    expect(itemField()).toBeNull();
    await act(async () => miraRow().click());
    expect(itemField()?.value).toBe("Silver key");
    expect(xpField()?.value).toBe("25");
  });

  it("says whose character each row is in the reader's language, also when the player has no name", async () => {
    const rowText = (name: string) => Array.from(container.querySelectorAll("button[aria-expanded]")).find((b) => b.textContent?.includes(name))?.textContent ?? "";
    expect(rowText("Mira")).toContain(`(${translate("campaign.playedBy", "en", { name: "P1" })})`);
    await act(async () => useLocaleStore.setState({ locale: "sv" }));
    expect(rowText("Mira")).toContain(`(${translate("campaign.playedBy", "sv", { name: "P1" })})`);
    expect(rowText("Mira")).not.toContain("(P1)");
    // The data's names, not the stored ones, head the Build view's attributes.
    const attr = getSystem().attributes.attributeNames[0];
    const shown = Array.from(container.querySelectorAll("span")).map((el) => el.firstChild?.textContent);
    expect(shown).toContain(tAttr(attr, "sv"));
    expect(shown).not.toContain(attr);
  });

  it("releases the open character from the Void through the DM endpoint after a confirmation, also at the last stage", async () => {
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(true);
    const release = Array.from(container.querySelectorAll("button")).find((b) => b.textContent === translate("void.release", "en"));
    await act(async () => release?.click());
    for (let i = 0; i < 5; i++) await act(() => new Promise((r) => setTimeout(r, 5)));
    expect(confirm).toHaveBeenCalledWith(translate("void.releaseConfirmFor", "en", { name: "Mira" }));
    confirm.mockRestore();
    const posts = vi.mocked(fetch).mock.calls.filter(([u]) => String(u) === "/api/campaigns/5/characters/control");
    expect(posts.map(([, init]) => JSON.parse(String(init?.body)))).toEqual([{ action: "releaseVoidCorruption", characterId: 7 }]);
  });

  it("marks a character with points given without XP, and says why when its row is open", async () => {
    const row = (name: string) => Array.from(container.querySelectorAll<HTMLButtonElement>("button[aria-expanded]")).find((b) => b.textContent?.includes(name))!;
    const badge = translate("campaign.overBudget", "en");
    expect(row("Mira").textContent).not.toContain(badge);
    expect(row("Bo").textContent).toContain(badge);
    const note = translate("campaign.overBudgetNote", "en", { points: BO_POINTS, budget: FREE + 1, free: FREE, bought: 1 });
    expect(container.textContent).not.toContain(note);
    await act(async () => row("Bo").click());
    expect(container.textContent).toContain(note);
    await act(async () => useLocaleStore.setState({ locale: "sv" }));
    expect(row("Bo").textContent).toContain(translate("campaign.overBudget", "sv"));
  });
});
