// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// The dashboard's "Get started" ticked "Join a campaign" for any
// campaign on the account, also one the player runs as DM, while the sheet
// still said it was left. Both now mean a character in a campaign.

const data = vi.hoisted(() => ({
  characters: undefined as { campaignId: number | null }[] | undefined,
  campaigns: undefined as { id: number; role: "dm" | "player"; name?: string; transferOffer?: { userId: string; name: string } | null }[] | undefined,
}));
const push = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));
vi.mock("@/hooks/useCampaignTransfer", () => ({
  useAcceptTransfer: () => ({ mutate: (_v: undefined, opts: { onSuccess: () => void }) => opts.onSuccess(), isPending: false }),
  useCloseTransfer: () => ({ mutate: vi.fn(), isPending: false }),
}));
vi.mock("@/hooks/useCharacters", () => ({ useCharacters: () => ({ data: data.characters }) }));
vi.mock("@/hooks/useCampaigns", () => ({ useCampaigns: () => ({ data: data.campaigns }) }));
vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

const { DashboardContent } = await import("./dashboard-content");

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
});

async function show(userName?: string): Promise<void> {
  await act(async () => root.render(<DashboardContent userName={userName} />));
}

/** Whether each "Get started" step is struck through as done. */
const stepsDone = (): boolean[] => [...container.querySelectorAll("ol li")].map((li) => li.className.includes("line-through"));

describe("DashboardContent's Get started", () => {
  it("leaves Join a campaign open for a DM whose only campaign is their own", async () => {
    data.characters = [];
    data.campaigns = [{ id: 1, role: "dm" }];
    await show("Mira");
    expect(stepsDone()).toEqual([false, false]);
  });

  it("leaves Join a campaign open for a player who joined without a character", async () => {
    data.characters = [];
    data.campaigns = [{ id: 1, role: "player" }];
    await show("Mira");
    expect(stepsDone()).toEqual([false, false]);
  });

  it("ticks only Create a character for a character outside any campaign", async () => {
    data.characters = [{ campaignId: null }];
    data.campaigns = [];
    await show("Mira");
    expect(stepsDone()).toEqual([true, false]);
  });

  it("shows an offer to take a campaign over, and opens the campaign once accepted", async () => {
    data.characters = [];
    data.campaigns = [
      { id: 4, role: "player", name: "Saga", transferOffer: { userId: "me", name: "Me" } },
      { id: 5, role: "player", name: "Other", transferOffer: null },
      { id: 6, role: "dm", name: "Mine", transferOffer: { userId: "u", name: "U" } },
    ];
    vi.spyOn(window, "confirm").mockReturnValue(true);
    await show("Mira");
    expect(container.textContent).toContain("You are offered Saga to take over.");
    expect(container.textContent).not.toContain("You are offered Other");
    expect(container.textContent).not.toContain("You are offered Mine");
    const accept = [...container.querySelectorAll("button")].find((b) => b.textContent === "Take over");
    await act(async () => accept?.click());
    expect(push).toHaveBeenCalledWith("/campaigns/4");
  });

  it("greets a player without a name as an adventurer, not 'Welcome, Welcome'", async () => {
    data.characters = [];
    data.campaigns = [];
    await show();
    expect(container.querySelector("h1")?.textContent).toBe("Welcome, adventurer");
  });
});
