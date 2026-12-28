// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SessionDataSchema } from "@/lib/schemas/session";
import { translate } from "@/lib/i18n";
import { useLocaleStore } from "@/stores/locale-store";

// In the session's play view the DM has the campaign page's shop
// control, the chat's pause and the long rest release under the party, the same components, on a
// wide screen and in the narrow Party tab; a viewer who is not the DM has
// neither. The scene, combat and log parts are not what this tests.

vi.mock("@/components/campaign/dm-shop", () => ({ DmShopControl: ({ campaignId }: { campaignId: number }) => <div data-testid="dm-shop">{campaignId}</div> }));
vi.mock("@/components/campaign/dm-chat-control", () => ({ DmChatControl: ({ campaignId }: { campaignId: number }) => <div data-testid="dm-chat">{campaignId}</div> }));
vi.mock("@/components/campaign/dm-rest-steal", () => ({ DmReleaseLongRest: ({ campaignId }: { campaignId: number }) => <div data-testid="dm-rest">{campaignId}</div> }));
vi.mock("./party-panel", () => ({ PartyPanel: () => <div data-testid="party" /> }));
vi.mock("./scene-list", () => ({ SceneList: () => null }));
vi.mock("./active-scene", () => ({ SceneHeader: () => null }));
vi.mock("./scene-content", () => ({ SceneContent: () => null }));
vi.mock("./scene-combat", () => ({ SceneCombat: () => null }));
vi.mock("./log-panel", () => ({ LogPanel: () => <div data-testid="log" /> }));
vi.mock("@/hooks/useStash", () => ({ useStashPlaces: () => [] }));
vi.mock("@/hooks/useSessionContent", () => ({ useSessionContent: () => ({}) }));

const media = vi.hoisted(() => ({ wide: true }));
vi.mock("@/hooks/useMediaQuery", () => ({ useMediaQuery: () => media.wide }));

import { PlayView } from "./play-view";

let container: HTMLDivElement;
let root: Root;
const data = SessionDataSchema.parse({});

async function render(isDm: boolean): Promise<void> {
  await act(async () =>
    root.render(<PlayView campaignId={9} data={data} characters={[]} isDm={isDm} disabled={false} onDataChange={() => {}} onGive={() => {}} onTakeBack={() => {}} />),
  );
}

const testIds = (): string[] => [...container.querySelectorAll("[data-testid]")].map((e) => e.getAttribute("data-testid") ?? "");

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  useLocaleStore.setState({ locale: "en" });
  media.wide = true;
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});

describe("PlayView's DM controls", () => {
  it("shows the DM the shop, the chat's pause and the long rest release right under the party, before the log", async () => {
    await render(true);
    expect(testIds()).toEqual(["party", "dm-shop", "dm-chat", "dm-rest", "log"]);
    expect(container.querySelector('[data-testid="dm-shop"]')?.textContent).toBe("9");
    expect(container.querySelector('[data-testid="dm-chat"]')?.textContent).toBe("9");
  });

  it("shows them to no one else", async () => {
    await render(false);
    expect(testIds()).toEqual(["party", "log"]);
  });

  it("puts them after the party in the narrow Party tab", async () => {
    media.wide = false;
    await render(true);
    const partyTab = [...container.querySelectorAll('[role="tab"]')].find((b) => b.textContent === translate("play.tabParty", "en"));
    await act(async () => (partyTab as HTMLButtonElement).click());
    expect(testIds()).toEqual(["party", "dm-shop", "dm-chat", "dm-rest"]);
    await render(false);
    expect(testIds()).toEqual(["party"]);
  });
});

// The area's own width, not the window's, decides between three columns
// and the party under the scene, so an expanded app menu at 1024 px does not
// squeeze the scene to 120 px. jsdom has no layout; this checks the classes.
describe("PlayView's wide layout", () => {
  it("has three columns only from a 55rem wide play area, with the party under the scene below that", async () => {
    await render(false);
    const asides = container.querySelectorAll("aside");
    const grid = asides[0].parentElement as HTMLElement;
    expect(grid.parentElement?.classList.contains("@container")).toBe(true);
    expect(grid.classList.contains("grid-cols-[15rem_minmax(0,1fr)]")).toBe(true);
    expect(grid.classList.contains("@min-[55rem]:grid-cols-[15rem_minmax(0,1fr)_21rem]")).toBe(true);
    expect(asides[0].classList.contains("row-span-2")).toBe(true);
    expect(asides[1].classList.contains("col-start-2")).toBe(true);
    expect(asides[1].classList.contains("@min-[55rem]:col-start-3")).toBe(true);
    // Under the scene the party is not a fixed-height scrolling column.
    expect(asides[1].classList.contains("sticky")).toBe(false);
    expect(asides[1].classList.contains("@min-[55rem]:sticky")).toBe(true);
  });
});
