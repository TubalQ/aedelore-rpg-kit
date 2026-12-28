// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { StashEntry, StashKind } from "@/lib/schemas/stash";

// Placing from the stash: planned equipment starts hidden from players,
// an item starts visible (players see items only once found), and the DM's
// choice is what is sent, also chosen characters.

const placed: Record<string, unknown>[] = [];

vi.mock("@/hooks/useSessions", () => ({
  useCampaignSessions: () => ({ data: [{ id: 5, sessionNumber: 1, title: "One", status: "active", encounters: [] }] }),
}));
const { party } = vi.hoisted(() => ({ party: [{ id: 1, name: "Aria" }, { id: 2, name: "Bo" }] }));
vi.mock("@/hooks/useCampaigns", () => ({ useCampaignCharacters: () => ({ data: party }) }));
vi.mock("@/hooks/useStash", () => ({
  usePlaceStashEntry: () => ({ mutate: (v: { placement: Record<string, unknown> }) => placed.push(v.placement), isPending: false }),
  useGiveStashEntry: () => ({ mutate: vi.fn(), isPending: false }),
}));

const { StashPlaceDialog } = await import("./stash-place-dialog");

const NAMES: Record<StashKind, string> = { quest: "Map", equipment: "Frost Blade", npc: "Ferryman", enemy: "Sentry", place: "Old Mill" };
const entry = (kind: StashKind): StashEntry => ({
  id: 7, kind, data: { name: NAMES[kind] }, sortOrder: 0, createdAt: "", updatedAt: "", placements: [], holders: [], uses: [], links: [], inTrash: false, shop: null,
});

let container: HTMLDivElement;
let root: Root;

async function open(kind: StashKind, mode: "place" | "give" = "place"): Promise<void> {
  await act(async () => root.render(<StashPlaceDialog campaignId={1} entry={entry(kind)} mode={mode} onModeChange={() => {}} onClose={() => {}} />));
}
/** The way of showing it that is picked: Everyone, DM only or Chosen characters. */
const checked = (): string | undefined => container.querySelector<HTMLButtonElement>('[role="group"] button[aria-pressed="true"]')?.textContent ?? undefined;
const pick = (text: string): Promise<void> =>
  act(async () => {
    Array.from(container.querySelectorAll<HTMLElement>("form button, form label")).find((el) => el.textContent === text)!.click();
  });
const submit = (): Promise<void> => act(async () => container.querySelector<HTMLFormElement>("form")!.requestSubmit());

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  placed.length = 0;
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});

describe("StashPlaceDialog visibility", () => {
  it("starts equipment hidden from players, and sends that", async () => {
    await open("equipment");
    expect(checked()).toBe("DM only");
    await submit();
    expect(placed[0]).toMatchObject({ sessionId: 5, visibleTo: "dm" });
  });

  it("starts an item hidden from players too", async () => {
    await open("quest");
    expect(checked()).toBe("DM only");
  });

  it("places an NPC hidden until the DM shares it, with no way to give it to a character", async () => {
    await open("npc", "give");
    expect(container.querySelector('[role="tablist"]')).toBeNull();
    expect(checked()).toBe("DM only");
    await submit();
    expect(placed[0]).toMatchObject({ sessionId: 5, visibleTo: "dm" });
  });

  it("sends what the DM picks", async () => {
    await open("equipment");
    await pick("Everyone");
    await submit();
    expect(placed[0]).toMatchObject({ visibleTo: "all" });
  });

  it("sends the names of the chosen characters, whose ids the save looks up", async () => {
    await open("quest");
    await pick("Chosen characters");
    await pick("Bo");
    expect(checked()).toBe("Chosen characters");
    await submit();
    expect(placed[0]).toMatchObject({ visibleTo: ["Bo"] });
  });

  it("places it hidden from every player when nobody is chosen", async () => {
    await open("quest");
    await pick("Chosen characters");
    await submit();
    expect(placed[0]).toMatchObject({ visibleTo: "dm" });
  });
});
