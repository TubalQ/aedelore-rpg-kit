// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useToastStore } from "@/stores/toast-store";
import { getSystem, setSystem } from "@/systems/runtime";
import { VOID_STAGES } from "@/lib/domain/test-fixtures/void-stages";
import { translate, type TranslationKey } from "@/lib/i18n";

// On the real sheet, a save carries the base of what it changed, so the
// server can merge it with what the DM or the AI wrote meanwhile; a conflict
// in the answer is shown to the player. The Void meter sits among the vitals
// at the top, with the buttons only for the campaign's DM.

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), back: vi.fn() }),
  usePathname: () => "/characters/1",
  useSearchParams: () => new URLSearchParams(window.location.search),
}));

const { CharacterSheet } = await import("./character-sheet");

let container: HTMLDivElement;
let root: Root;
let puts: Record<string, unknown>[];
let putReply: (body: Record<string, unknown>) => Record<string, unknown>;
const originalSystem = getSystem();

const ROW = {
  id: 1, userId: "u", campaignId: null as number | null, name: "Mira", xp: 0, xpSpent: 0,
  raceClassLocked: false, attributesLocked: false, abilitiesLocked: false,
  createdAt: "2026-11-11T00:00:00Z", updatedAt: "2026-11-11T00:00:00Z", deletedAt: null, viewerIsDm: false,
  data: { hp: 10, maxHp: 20 },
};
let row: typeof ROW = ROW;

async function fakeFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const url = String(input);
  if (url === "/api/characters/1" && (!init?.method || init.method === "GET")) return new Response(JSON.stringify(row), { status: 200 });
  if (url === "/api/characters/1" && init?.method === "PUT") {
    const body = JSON.parse(String(init.body)) as Record<string, unknown>;
    puts.push(body);
    return new Response(JSON.stringify(putReply(body)), { status: 200 });
  }
  if (url.endsWith("/players")) return new Response(JSON.stringify([]), { status: 200 });
  return new Response(JSON.stringify({}), { status: 200 });
}

async function settle(): Promise<void> {
  for (let i = 0; i < 10; i++) await act(() => new Promise((r) => setTimeout(r, 10)));
}

async function mount(): Promise<void> {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () =>
    root.render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <CharacterSheet id={1} />
      </QueryClientProvider>,
    ),
  );
  await settle();
}

async function unmount(): Promise<void> {
  await act(async () => root.unmount());
  container.remove();
}

beforeEach(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  vi.stubGlobal("fetch", vi.fn(fakeFetch));
  setSystem({ ...originalSystem, voidCorruption: { stages: VOID_STAGES } });
  row = ROW;
  puts = [];
  useToastStore.setState({ toasts: [] });
  await mount();
});

afterEach(async () => {
  await unmount();
  vi.unstubAllGlobals();
  setSystem(originalSystem);
});

const heal = (): Promise<void> =>
  act(async () => {
    container.querySelector<HTMLButtonElement>('button[aria-label="Increase HP"]')!.click();
  });

describe("CharacterSheet saves against its base", () => {
  it("sends the value the change started from", async () => {
    // The DM dealt 5 damage meanwhile: the server merges and answers 6.
    putReply = () => ({ ...ROW, data: { ...ROW.data, hp: 6 } });
    await heal();
    await settle();
    expect(puts).toEqual([{ data: { hp: 11 }, base: { hp: 10 } }]);
  });

  it("tells the player when part of a save was not written", async () => {
    putReply = () => ({ ...ROW, conflicts: ["questItems"] });
    await heal();
    await settle();
    const messages = useToastStore.getState().toasts.map((t) => t.message);
    expect(messages.some((m) => m.includes("was not saved") || m.includes("sparades inte"))).toBe(true);
  });

  it("names another tab among the places the change could come from", async () => {
    putReply = () => ({ ...ROW, conflicts: ["questItems"] });
    await heal();
    await settle();
    const message = useToastStore.getState().toasts.map((t) => t.message).find((m) => m.includes("was not saved") || m.includes("sparades inte"));
    expect(message).toMatch(/another tab|annan flik/);
    expect(message).toMatch(/by the DM or by the AI|av DM:n eller av AI:n/);
  });
});

describe("CharacterSheet shows the Void meter among the vitals", () => {
  const meter = (): HTMLElement | null => container.querySelector('[role="meter"]');
  const voidButtons = (): HTMLButtonElement[] =>
    [...container.querySelectorAll("button")].filter((b) => /Void/.test(b.getAttribute("aria-label") ?? ""));

  it("sits after Willpower at the top, before the tabs, and is the only one on the sheet", async () => {
    const willpower = container.querySelector('button[aria-label="Increase Willpower"]');
    const tabs = container.querySelector('[role="tablist"]');
    expect(container.querySelectorAll('[role="meter"]')).toHaveLength(1);
    expect(willpower && meter() && willpower.compareDocumentPosition(meter()!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(tabs && meter() && tabs.compareDocumentPosition(meter()!) & Node.DOCUMENT_POSITION_PRECEDING).toBeTruthy();
  });

  it("gives the owner no buttons for it", async () => {
    expect(voidButtons()).toHaveLength(0);
    expect(container.textContent).toContain(translate("void.dmOnly", "en"));
  });

  it("gives the owner no buttons for it when the character is in a campaign", async () => {
    await unmount();
    row = { ...ROW, campaignId: 7, viewerIsDm: false };
    await mount();
    expect(meter()).not.toBeNull();
    expect(voidButtons()).toHaveLength(0);
    expect(container.textContent).toContain(translate("void.dmOnly", "en"));
  });

  it("gives the campaign's DM the buttons, sent to the DM endpoint", async () => {
    await unmount();
    row = { ...ROW, campaignId: 7, viewerIsDm: true };
    await mount();
    expect(voidButtons().map((b) => b.getAttribute("aria-label"))).toEqual([translate("void.lower", "en"), translate("void.raise", "en")]);
    await act(async () => voidButtons()[1].click());
    await settle();
    const calls = vi.mocked(fetch).mock.calls.filter(([u]) => String(u) === "/api/campaigns/7/characters/control");
    expect(calls.map(([, init]) => JSON.parse(String(init?.body)))).toEqual([{ action: "setVoidCorruption", characterId: 1, delta: 1 }]);
  });

  it("gives the campaign's DM a release from the Void, sent to the DM endpoint after a confirmation, and the owner none", async () => {
    const release = (): HTMLButtonElement | undefined => [...container.querySelectorAll("button")].find((b) => b.textContent === translate("void.release", "en"));
    await unmount();
    row = { ...ROW, campaignId: 7, viewerIsDm: false, data: { ...ROW.data, voidCorruption: 4 } as typeof ROW.data };
    await mount();
    expect(release()).toBeUndefined();
    await unmount();
    row = { ...ROW, campaignId: 7, viewerIsDm: true, data: { ...ROW.data, voidCorruption: 4 } as typeof ROW.data };
    await mount();
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(true);
    await act(async () => release()?.click());
    await settle();
    confirm.mockRestore();
    const calls = vi.mocked(fetch).mock.calls.filter(([u]) => String(u) === "/api/campaigns/7/characters/control");
    expect(calls.map(([, init]) => JSON.parse(String(init?.body)))).toEqual([{ action: "releaseVoidCorruption", characterId: 1 }]);
  });
});

// The DM mode bypasses the locks for editing, but the progression shows
// the real ones, and its buttons go to the DM's control endpoint (the owner's
// lock route only serves the owner).
describe("CharacterSheet shows the campaign's DM the real locks", () => {
  const openLadder = async (): Promise<void> => {
    const toggle = container.querySelector<HTMLButtonElement>("button[aria-expanded]")!;
    if (toggle.getAttribute("aria-expanded") === "false") await act(async () => toggle.click());
  };
  const button = (text: string): HTMLButtonElement | undefined =>
    [...container.querySelectorAll("button")].find((b) => b.textContent === text);
  const lock = (step: TranslationKey): string => `${translate("progression.lock", "en")} ${translate(step, "en")}`;
  const unlock = (step: TranslationKey): string => `${translate("progression.unlock", "en")} ${translate(step, "en")}`;
  const lockedRow = { ...ROW, campaignId: 7, raceClassLocked: true, attributesLocked: true, data: { ...ROW.data, race: "Human", class: "Warrior" } as typeof ROW.data };

  it("counts the locked steps and offers the DM to unlock and lock, through the DM endpoint", async () => {
    await unmount();
    row = { ...lockedRow, viewerIsDm: true };
    await mount();
    await openLadder();
    expect(container.textContent).toContain(translate("progression.stepsDone", "en", { done: 2, total: 3 }));
    expect(button(lock("progression.raceClass"))).toBeUndefined();
    await act(async () => button(unlock("progression.attributes"))!.click());
    await act(async () => button(lock("progression.abilities"))!.click());
    await settle();
    const control = vi.mocked(fetch).mock.calls.filter(([u]) => String(u) === "/api/campaigns/7/characters/control");
    expect(control.map(([, init]) => JSON.parse(String(init?.body)))).toEqual([
      { action: "setLocks", characterId: 1, attributesLocked: false },
      { action: "setLocks", characterId: 1, abilitiesLocked: true },
    ]);
    expect(vi.mocked(fetch).mock.calls.filter(([u]) => String(u) === "/api/characters/1/lock")).toHaveLength(0);
  });

  it("gives the owner in the campaign the same count and no unlock", async () => {
    await unmount();
    row = { ...lockedRow, viewerIsDm: false };
    await mount();
    await openLadder();
    expect(container.textContent).toContain(translate("progression.stepsDone", "en", { done: 2, total: 3 }));
    expect(button(unlock("progression.attributes"))).toBeUndefined();
  });
});
