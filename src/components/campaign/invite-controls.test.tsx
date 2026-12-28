// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { translate, type TranslationKey } from "@/lib/i18n";
import { useLocaleStore } from "@/stores/locale-store";
import type { CampaignPlayer } from "@/lib/schemas/campaign";

// The DM's invite panel: New code and
// Close invitations, each asked first with a question that says everyone
// stays, and no button that throws the whole group out. Removing a player
// offers a new code, not ticked from the start, when there is a code to replace.

const hooks = vi.hoisted(() => ({
  generate: vi.fn(),
  change: vi.fn(),
  remove: vi.fn(),
  players: [] as CampaignPlayer[],
}));
vi.mock("@/hooks/useCampaigns", () => ({
  useGenerateShareCode: () => ({ mutate: hooks.generate, isPending: false }),
  useChangeShareCode: () => ({ mutate: hooks.change, isPending: false }),
  useCampaignPlayers: () => ({ data: hooks.players }),
  useRemovePlayer: () => ({ mutate: hooks.remove, isPending: false }),
}));

const { CampaignShareCode } = await import("./campaign-share-code");
const { CampaignPlayers } = await import("./campaign-players");

let container: HTMLDivElement;
let root: Root;
const sv = (key: TranslationKey, params?: Record<string, string | number>): string => translate(key, "sv", params);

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

describe("CampaignShareCode", () => {
  it("offers New code and Close invitations and nothing that removes the players", async () => {
    await act(async () => root.render(<CampaignShareCode campaignId={7} shareCode="ABCD2345" />));
    expect(buttonNamed(sv("campaign.newShareCode"))).toBeDefined();
    expect(buttonNamed(sv("campaign.closeInvites"))).toBeDefined();
    expect(container.textContent).not.toContain("Återkalla");
  });

  it("asks first, says everyone stays, and only then changes the code", async () => {
    const confirm = vi.spyOn(window, "confirm").mockReturnValueOnce(false).mockReturnValue(true);
    await act(async () => root.render(<CampaignShareCode campaignId={7} shareCode="ABCD2345" />));

    await click(sv("campaign.newShareCode"));
    expect(hooks.change).not.toHaveBeenCalled();
    await click(sv("campaign.newShareCode"));
    expect(hooks.change).toHaveBeenLastCalledWith("rotate");
    await click(sv("campaign.closeInvites"));
    expect(hooks.change).toHaveBeenLastCalledWith("close");

    expect(confirm.mock.calls.map(([question]) => question)).toEqual([
      sv("campaign.newShareCodeConfirm"),
      sv("campaign.newShareCodeConfirm"),
      sv("campaign.closeInvitesConfirm"),
    ]);
    for (const [question] of confirm.mock.calls) expect(question).toContain("Alla i kampanjen är kvar");
    expect(translate("campaign.closeInvitesConfirm", "en")).toContain("Everyone in the campaign stays");
  });

  it("opens closed invitations with a new code", async () => {
    await act(async () => root.render(<CampaignShareCode campaignId={7} shareCode={null} />));
    expect(buttonNamed(sv("campaign.closeInvites"))).toBeUndefined();
    await click(sv("campaign.generateShareCode"));
    expect(hooks.generate).toHaveBeenCalledTimes(1);
  });
});

describe("CampaignPlayers: the remove dialog", () => {
  const player: CampaignPlayer = { id: "p-1", username: "Mira", joinedAt: new Date(0), accountDeleted: false, character: null };
  const checkbox = (): HTMLInputElement | null => document.querySelector<HTMLInputElement>('[role="dialog"] input[type="checkbox"]');

  async function openDialog(hasShareCode: boolean): Promise<void> {
    hooks.players = [player];
    await act(async () => root.render(<CampaignPlayers campaignId={7} hasShareCode={hasShareCode} />));
    await click(sv("campaign.removePlayer"));
    expect(document.querySelector('[role="dialog"]')?.textContent).toContain(sv("campaign.removePlayerTitle", { name: "Mira" }));
  }
  const confirmRemove = async (): Promise<void> => {
    const submit = document.querySelector<HTMLButtonElement>('[role="dialog"] button[type="submit"]');
    if (!submit) throw new Error("no Remove in the dialog");
    await act(async () => submit.click());
  };

  it("offers a new code, not ticked from the start, and removes without one", async () => {
    await openDialog(true);
    expect(checkbox()?.checked).toBe(false);
    expect(hooks.remove).not.toHaveBeenCalled();
    await confirmRemove();
    expect(hooks.remove).toHaveBeenCalledWith({ playerId: "p-1", newCode: false }, expect.anything());
  });

  it("sends a new code with the removal when the DM ticks it", async () => {
    await openDialog(true);
    await act(async () => checkbox()?.click());
    expect(checkbox()?.checked).toBe(true);
    await confirmRemove();
    expect(hooks.remove).toHaveBeenCalledWith({ playerId: "p-1", newCode: true }, expect.anything());
  });

  it("offers no new code while the invitations are closed", async () => {
    await openDialog(false);
    expect(checkbox()).toBeNull();
    await confirmRemove();
    expect(hooks.remove).toHaveBeenCalledWith({ playerId: "p-1", newCode: false }, expect.anything());
  });

  it("removes nobody on Cancel", async () => {
    await openDialog(true);
    await click(sv("common.cancel"));
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(hooks.remove).not.toHaveBeenCalled();
  });
});

describe("CampaignPlayers: a member without a display name", () => {
  it("is shown as Player, as the API sends no name for them", async () => {
    hooks.players = [{ id: "p-2", username: null, joinedAt: new Date(0), accountDeleted: false, character: null }];
    await act(async () => root.render(<CampaignPlayers campaignId={7} hasShareCode={false} />));
    expect(document.body.textContent).toContain(sv("campaign.unnamedPlayer"));
    expect(sv("campaign.unnamedPlayer")).toBe("Spelare");
  });
});

describe("CampaignPlayers: the name of a member", () => {
  const character = { id: 3, name: "Dino", race: null, class: null };

  it("shows the display name and then the character", async () => {
    hooks.players = [{ id: "p-1", username: "Mira", joinedAt: new Date(0), accountDeleted: false, character }];
    await act(async () => root.render(<CampaignPlayers campaignId={7} hasShareCode />));
    expect(document.body.textContent).toContain("Mira· Dino");
  });

  it("shows the character's name once when the member has no display name", async () => {
    // The server shows the character's name in place of a missing display name (shown-name.ts).
    hooks.players = [{ id: "p-1", username: "Dino", joinedAt: new Date(0), accountDeleted: false, character }];
    await act(async () => root.render(<CampaignPlayers campaignId={7} hasShareCode />));
    expect(document.body.textContent?.match(/Dino/g)).toHaveLength(1);
  });
});
