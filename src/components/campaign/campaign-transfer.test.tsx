// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { translate, type TranslationKey } from "@/lib/i18n";
import { useLocaleStore } from "@/stores/locale-store";
import type { CampaignPlayer, CampaignWithCounts } from "@/lib/schemas/campaign";

// Handing a campaign over: the DM picks a player and offers,
// asked first; with an offer open the DM sees who it is for and can withdraw
// it. The member it is for sees the offer and accepts or declines, each asked
// first. The account deletion page links each campaign with players to its
// hand-over, shows an open offer as waiting and warns about it on confirm.

const hooks = vi.hoisted(() => ({
  offer: vi.fn(),
  close: vi.fn(),
  accept: vi.fn(),
  players: [] as CampaignPlayer[],
  campaigns: [] as CampaignWithCounts[],
}));
vi.mock("@/hooks/useCampaigns", () => ({
  useCampaigns: () => ({ data: hooks.campaigns, error: null }),
  useCampaignPlayers: () => ({ data: hooks.players }),
}));
vi.mock("@/hooks/useCampaignTransfer", () => ({
  useOfferTransfer: () => ({ mutate: hooks.offer, isPending: false }),
  useCloseTransfer: () => ({ mutate: hooks.close, isPending: false }),
  useAcceptTransfer: () => ({ mutate: hooks.accept, isPending: false }),
}));
vi.mock("next-auth/react", () => ({ signOut: vi.fn() }));

const { CampaignTransfer } = await import("./campaign-transfer");
const { TransferOfferNotice } = await import("./transfer-offer-notice");
const { DangerZone } = await import("@/app/(app)/settings/danger-zone");

let container: HTMLDivElement;
let root: Root;
const sv = (key: TranslationKey, params?: Record<string, string | number>): string => translate(key, "sv", params);

const player = (id: string, username: string, accountDeleted = false): CampaignPlayer => ({ id, username, joinedAt: new Date(0), accountDeleted, character: null });
const campaign = (over: Partial<CampaignWithCounts>): CampaignWithCounts => ({
  id: 7,
  userId: "dm",
  name: "Saga",
  description: null,
  shareCode: null,
  catalogStatus: null,
  catalogLang: null,
  createdAt: new Date(0),
  updatedAt: new Date(0),
  deletedAt: null,
  sessionCount: 0,
  playerCount: 2,
  role: "dm",
  lastActiveSessionId: null,
  transferOffer: null,
  ...over,
});

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  useLocaleStore.setState({ locale: "sv" });
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  hooks.players = [];
  hooks.campaigns = [];
  vi.clearAllMocks();
  vi.restoreAllMocks();
});

const buttonNamed = (label: string): HTMLButtonElement | undefined =>
  [...document.querySelectorAll("button")].find((b) => b.textContent === label);
const click = async (label: string): Promise<void> => {
  const button = buttonNamed(label);
  if (!button) throw new Error(`no button "${label}"`);
  await act(async () => button.click());
};
const choose = async (value: string): Promise<void> => {
  const select = container.querySelector("select");
  if (!select) throw new Error("no select");
  await act(async () => {
    const setValue = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")?.set;
    setValue?.call(select, value);
    select.dispatchEvent(new Event("change", { bubbles: true }));
  });
};

describe("CampaignTransfer (the DM)", () => {
  it("leaves out a member who deleted their account, whose character stays in the campaign", async () => {
    hooks.players = [player("u1", "Ana"), player("u2", "Bo", true)];
    hooks.campaigns = [campaign({})];
    await act(async () => root.render(<CampaignTransfer campaignId={7} campaignName="Saga" />));
    const options = [...container.querySelectorAll("option")].map((o) => o.value).filter(Boolean);
    expect(options).toEqual(["u1"]);
  });

  it("offers the chosen player the campaign, after asking", async () => {
    hooks.players = [player("u1", "Ana"), player("u2", "Bo")];
    hooks.campaigns = [campaign({})];
    const confirm = vi.spyOn(window, "confirm").mockReturnValueOnce(false).mockReturnValue(true);
    await act(async () => root.render(<CampaignTransfer campaignId={7} campaignName="Saga" />));

    expect(buttonNamed(sv("campaign.transfer.offer"))?.disabled).toBe(true);
    await choose("u2");
    await click(sv("campaign.transfer.offer"));
    expect(hooks.offer).not.toHaveBeenCalled();
    await click(sv("campaign.transfer.offer"));
    expect(hooks.offer).toHaveBeenCalledWith({ userId: "u2" }, expect.anything());
    expect(confirm).toHaveBeenLastCalledWith(sv("campaign.transfer.offerConfirm", { name: "Bo", campaign: "Saga" }));
  });

  it("shows who the open offer is for, and withdraws it", async () => {
    hooks.players = [player("u1", "Ana")];
    hooks.campaigns = [campaign({ transferOffer: { userId: "u1", name: "Ana" } })];
    await act(async () => root.render(<CampaignTransfer campaignId={7} campaignName="Saga" />));

    expect(container.textContent).toContain(sv("campaign.transfer.pending", { name: "Ana" }));
    expect(container.querySelector("select")).toBeNull();
    await click(sv("campaign.transfer.withdraw"));
    expect(hooks.close).toHaveBeenCalledTimes(1);
  });

  it("says a campaign without players cannot be handed over yet", async () => {
    hooks.campaigns = [campaign({ playerCount: 0 })];
    await act(async () => root.render(<CampaignTransfer campaignId={7} campaignName="Saga" />));
    expect(container.textContent).toContain(sv("campaign.transfer.noPlayers"));
    expect(buttonNamed(sv("campaign.transfer.offer"))).toBeUndefined();
  });
});

describe("TransferOfferNotice (the member)", () => {
  it("accepts after asking, and then calls back", async () => {
    const onAccepted = vi.fn();
    hooks.accept.mockImplementation((_v: undefined, opts: { onSuccess: () => void }) => opts.onSuccess());
    const confirm = vi.spyOn(window, "confirm").mockReturnValueOnce(false).mockReturnValue(true);
    await act(async () => root.render(<TransferOfferNotice campaignId={7} campaignName="Saga" onAccepted={onAccepted} />));

    expect(container.textContent).toContain(sv("campaign.transfer.offeredToYou", { campaign: "Saga" }));
    await click(sv("campaign.transfer.accept"));
    expect(hooks.accept).not.toHaveBeenCalled();
    await click(sv("campaign.transfer.accept"));
    expect(hooks.accept).toHaveBeenCalledTimes(1);
    expect(onAccepted).toHaveBeenCalledTimes(1);
    expect(confirm).toHaveBeenLastCalledWith(sv("campaign.transfer.acceptConfirm", { campaign: "Saga" }));
  });

  it("declines after asking", async () => {
    vi.spyOn(window, "confirm").mockReturnValue(true);
    await act(async () => root.render(<TransferOfferNotice campaignId={7} campaignName="Saga" />));
    await click(sv("campaign.transfer.decline"));
    expect(hooks.close).toHaveBeenCalledTimes(1);
    expect(hooks.accept).not.toHaveBeenCalled();
    expect(container.querySelector("a")).toBeNull();
  });
});

describe("DangerZone", () => {
  it("links each campaign with players to its hand-over", async () => {
    hooks.campaigns = [campaign({ id: 7 }), campaign({ id: 8, name: "Solo", playerCount: 0 }), campaign({ id: 9, role: "player" })];
    await act(async () => root.render(<DangerZone trashDays={30} keycloakStep={false} />));
    // The page also links to /privacy; only the hand-over links are counted.
    const links = [...container.querySelectorAll("a")].map((a) => a.getAttribute("href")).filter((h) => h?.endsWith("#transfer"));
    expect(links).toEqual(["/campaigns/7?tab=overview#transfer"]);
    expect(container.textContent).toContain(sv("settings.deleteCampaignTransfer"));
  });

  it("shows an open offer as waiting, and warns about it before the deletion", async () => {
    hooks.campaigns = [campaign({ id: 7, transferOffer: { userId: "u1", name: "Ana" } }), campaign({ id: 8, name: "Krönika" })];
    await act(async () => root.render(<DangerZone trashDays={30} keycloakStep={false} />));
    const links = [...container.querySelectorAll("a")]
      .filter((a) => a.getAttribute("href")?.endsWith("#transfer"))
      .map((a) => [a.getAttribute("href"), a.textContent]);
    expect(links).toEqual([
      ["/campaigns/7?tab=overview#transfer", sv("settings.deleteCampaignOffered", { name: "Ana" })],
      ["/campaigns/8?tab=overview#transfer", sv("settings.deleteCampaignTransfer")],
    ]);
    expect(container.textContent).not.toContain(sv("settings.deletePendingTransfers"));

    await click(sv("settings.deleteAccount"));
    expect(container.textContent).toContain(sv("settings.deletePendingTransfers"));
    expect(container.textContent).toContain(sv("settings.deleteConfirmText"));
  });

  it("does not warn about offers when none is open", async () => {
    hooks.campaigns = [campaign({ id: 7 })];
    await act(async () => root.render(<DangerZone trashDays={30} keycloakStep={false} />));
    await click(sv("settings.deleteAccount"));
    expect(container.textContent).toContain(sv("settings.deleteConfirmText"));
    expect(container.textContent).not.toContain(sv("settings.deletePendingTransfers"));
  });
});
