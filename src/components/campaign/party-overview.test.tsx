// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CharacterDataSchema } from "@/lib/schemas/character";
import { ATTRIBUTE_NAMES, attributeAbbr } from "@/lib/domain/attributes";
import { tAttr } from "@/lib/i18n";
import { useLocaleStore } from "@/stores/locale-store";
import { PartyOverview } from "./party-overview";

// The party table beside Manage: its column heads are the data's short forms,
// and hovering one names the attribute in the reader's language (the head
// said Strength with Swedish chosen).

let container: HTMLDivElement;
let root: Root;

const CHARACTERS = [
  { id: 7, name: "Mira", playerName: "P1", playerId: "p1", xp: 10, xpSpent: 0, raceClassLocked: false, attributesLocked: false, abilitiesLocked: false, isOwn: false, data: CharacterDataSchema.parse({ hp: 5, maxHp: 10 }) },
];

async function render(): Promise<void> {
  await act(async () =>
    root.render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <PartyOverview campaignId={5} />
      </QueryClientProvider>,
    ),
  );
  for (let i = 0; i < 5; i++) await act(() => new Promise((r) => setTimeout(r, 5)));
}

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(CHARACTERS), { status: 200 })));
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
  useLocaleStore.setState({ locale: "en" });
});

describe("PartyOverview", () => {
  it("names each attribute column in the reader's language", async () => {
    useLocaleStore.setState({ locale: "sv" });
    await render();
    const heads = Array.from(container.querySelectorAll("th[title]"));
    expect(heads.map((th) => th.getAttribute("title"))).toEqual(ATTRIBUTE_NAMES.map((a) => tAttr(a, "sv")));
    expect(heads.map((th) => th.textContent)).toEqual(ATTRIBUTE_NAMES.map((a) => attributeAbbr(a)));
    expect(ATTRIBUTE_NAMES.some((a) => tAttr(a, "sv") !== a)).toBe(true);
  });
});
