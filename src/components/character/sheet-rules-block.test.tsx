// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getSystem, setSystem } from "@/systems/runtime";
import { translate } from "@/lib/i18n";

// The rules block on the sheet: the band's bounds come from the
// game data, food is a die picked in a select, and in a campaign only
// its DM gets the Worthiness buttons.

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), back: vi.fn() }),
  usePathname: () => "/characters/1",
  useSearchParams: () => new URLSearchParams(window.location.search),
}));

const { CharacterSheet } = await import("./character-sheet");

let container: HTMLDivElement;
let root: Root;
let puts: Record<string, unknown>[];
const originalSystem = getSystem();

const ROW = {
  id: 1, userId: "u", campaignId: null as number | null, name: "Mira", xp: 0, xpSpent: 0,
  raceClassLocked: true, attributesLocked: true, abilitiesLocked: true, locksDmHeld: false,
  createdAt: "2026-11-11T00:00:00Z", updatedAt: "2026-11-11T00:00:00Z", deletedAt: null,
  viewerIsDm: false, viewerRunsCampaign: false,
  data: { hp: 10, maxHp: 20, willpower: 2, food: 0, worthiness: 2, gold: 5 },
};
let row: typeof ROW = ROW;

async function fakeFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const url = String(input);
  if (url === "/api/characters/1" && (!init?.method || init.method === "GET")) return new Response(JSON.stringify(row), { status: 200 });
  if (url === "/api/characters/1" && init?.method === "PUT") {
    const body = JSON.parse(String(init.body)) as Record<string, unknown>;
    puts.push(body);
    return new Response(JSON.stringify({ ...row, data: { ...row.data, ...(body.data as object) } }), { status: 200 });
  }
  if (url.endsWith("/players")) return new Response(JSON.stringify([]), { status: 200 });
  return new Response(JSON.stringify({}), { status: 200 });
}

async function settle(): Promise<void> {
  for (let i = 0; i < 10; i++) await act(() => new Promise((r) => setTimeout(r, 10)));
}

async function mount(next: Partial<typeof ROW> = {}): Promise<void> {
  row = { ...ROW, ...next };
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

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  vi.stubGlobal("fetch", vi.fn(fakeFetch));
  setSystem(originalSystem);
  puts = [];
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
  setSystem(originalSystem);
});

const button = (label: string): HTMLButtonElement | undefined =>
  [...container.querySelectorAll("button")].find((b) => b.getAttribute("aria-label") === label);
const foodSelect = (): HTMLSelectElement | null => container.querySelector<HTMLSelectElement>('select[aria-label="Food"]');

describe("the sheet's food", () => {
  it("is a select of the rules' dice, with 0 as not set", async () => {
    await mount();
    const select = foodSelect();
    expect(select?.value).toBe("0");
    expect([...(select?.options ?? [])].map((o) => o.textContent)).toEqual([translate("overview.foodNotSet", "en"), "D6", "D10"]);
  });

  it("saves the die picked", async () => {
    await mount();
    await act(async () => {
      const select = foodSelect()!;
      select.value = "10";
      select.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await settle();
    expect(puts.map((p) => p.data)).toContainEqual({ food: 10 });
  });

  it("offers the values as the admin set them", async () => {
    setSystem({ ...originalSystem, rules: { ...originalSystem.rules, food: { values: [0, 4, 8, 12] } } });
    await mount();
    expect([...(foodSelect()?.options ?? [])].map((o) => o.value)).toEqual(["0", "4", "8", "12"]);
  });
});

describe("the band's bounds come from the rules block", () => {
  it("shows Willpower against the block's max", async () => {
    setSystem({ ...originalSystem, rules: { ...originalSystem.rules, willpower: { ...originalSystem.rules.willpower, max: 5 } } });
    await mount();
    const increase = button("Increase Willpower");
    expect(increase?.previousElementSibling?.textContent).toBe("2/5");
  });
});

describe("Worthiness in a campaign", () => {
  const steps = (): (HTMLButtonElement | undefined)[] => [button("Decrease Worthiness"), button("Increase Worthiness")];

  it("gives the owner the buttons outside a campaign", async () => {
    await mount();
    expect(steps().every(Boolean)).toBe(true);
    await act(async () => button("Increase Worthiness")!.click());
    // Worthiness saves after the autosave's pause.
    await act(() => new Promise((r) => setTimeout(r, 1700)));
    await settle();
    expect(puts.map((p) => p.data)).toContainEqual({ worthiness: 3 });
  });

  it("shows it read-only to the player in a campaign, with a note", async () => {
    await mount({ campaignId: 7 });
    expect(steps().some(Boolean)).toBe(false);
    expect(container.textContent).toContain(translate("overview.worthinessDmOnly", "en"));
  });

  it("gives the campaign's DM the buttons, also on the DM's own character", async () => {
    await mount({ campaignId: 7, viewerIsDm: true, viewerRunsCampaign: true });
    expect(steps().every(Boolean)).toBe(true);
    await act(async () => root.unmount());
    container.remove();
    await mount({ campaignId: 7, viewerIsDm: false, viewerRunsCampaign: true });
    expect(steps().every(Boolean)).toBe(true);
  });
});
