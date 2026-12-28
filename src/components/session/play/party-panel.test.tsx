// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getSystem, setSystem } from "@/systems/runtime";
import { VOID_STAGES } from "@/lib/domain/test-fixtures/void-stages";
import type { VoidStageData } from "@/lib/domain/void-corruption";
import { CharacterDataSchema } from "@/lib/schemas/character";
import type { CampaignCharacter } from "@/lib/db/queries/campaigns";
import { translate } from "@/lib/i18n";
import { useLocaleStore } from "@/stores/locale-store";

const control = vi.hoisted(() => ({ mutate: vi.fn(), isPending: false }));
vi.mock("@/hooks/useCampaigns", () => ({ useDmCharacterControl: () => control }));

import { PartyPanel } from "./party-panel";

// The party panel in play is where the DM is during the session: next to each
// character's HP it shows the Void corruption step and the stage's name, and
// steps it with the same DM endpoint (lowering stops at 0 and from the stage
// where the DM takes over, raising at the last stage).

let container: HTMLDivElement;
let root: Root;
const original = getSystem();
// The DM takes over at the third of four stages, so that stage and the last differ.
const STAGES: VoidStageData[] = VOID_STAGES.map((s, i) => ({ ...s, gmTakesOver: i === 2 }));
const TURNING = 3;

const character = (id: number, name: string, voidCorruption: number, hp = 5): CampaignCharacter => ({
  id, name, playerName: null, playerId: `p${id}`, xp: 0, xpSpent: 0, raceClassLocked: false, attributesLocked: false, abilitiesLocked: false, isOwn: false,
  data: CharacterDataSchema.parse({ hp, maxHp: 10, voidCorruption }),
});

async function render(characters: CampaignCharacter[], disabled = false): Promise<void> {
  await act(async () => root.render(<PartyPanel campaignId={5} characters={characters} disabled={disabled} />));
}

const button = (key: "play.voidDown" | "play.voidUp" | "play.hpDown" | "play.hpUp", name: string): HTMLButtonElement | undefined =>
  [...container.querySelectorAll("button")].find((b) => b.getAttribute("aria-label") === translate(key, "en", { name }));

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  setSystem({ ...original, voidCorruption: { stages: STAGES } });
  useLocaleStore.setState({ locale: "en" });
  control.mutate.mockReset();
  control.isPending = false;
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  setSystem(original);
});

describe("PartyPanel Void corruption", () => {
  it("shows each character's step and stage name, and steps it through the DM endpoint", async () => {
    await render([character(7, "Mira", 2), character(8, "Bo", 0)]);
    expect(container.textContent).toContain(`2/${STAGES.length}`);
    expect(container.textContent).toContain(STAGES[1].labelEn);
    expect(container.textContent).toContain(`0/${STAGES.length}`);
    await act(async () => button("play.voidUp", "Mira")?.click());
    await act(async () => button("play.voidDown", "Mira")?.click());
    expect(control.mutate.mock.calls).toEqual([
      [{ action: "setVoidCorruption", characterId: 7, delta: 1 }],
      [{ action: "setVoidCorruption", characterId: 7, delta: -1 }],
    ]);
  });

  it("labels each character's Void row with the character's name", async () => {
    await render([character(7, "Mira", 2), character(8, "Bo", 0)]);
    const groups = [...container.querySelectorAll('[role="group"]')].map((g) => g.getAttribute("aria-label"));
    expect(groups).toEqual([translate("play.voidGroup", "en", { name: "Mira" }), translate("play.voidGroup", "en", { name: "Bo" })]);
  });

  it("names the stage in the reader's language", async () => {
    useLocaleStore.setState({ locale: "sv" });
    await render([character(7, "Mira", 2)]);
    expect(container.textContent).toContain(STAGES[1].labelSv);
    expect([...container.querySelectorAll("button")].some((b) => b.getAttribute("aria-label") === translate("play.voidUp", "sv", { name: "Mira" }))).toBe(true);
  });

  it("does not lower at 0 or from the stage where the DM takes over, and does not raise at the last stage", async () => {
    await render([character(1, "Zero", 0), character(2, "Before", TURNING - 1), character(3, "Turned", TURNING), character(4, "Max", STAGES.length)]);
    expect(button("play.voidDown", "Zero")?.disabled).toBe(true);
    expect(button("play.voidUp", "Zero")?.disabled).toBe(false);
    expect(button("play.voidDown", "Before")?.disabled).toBe(false);
    expect(button("play.voidDown", "Turned")?.disabled).toBe(true);
    expect(button("play.voidDown", "Turned")?.title).toBe(translate("void.final", "en"));
    expect(button("play.voidUp", "Turned")?.disabled).toBe(false);
    expect(button("play.voidUp", "Max")?.disabled).toBe(true);
  });

  it("releases a character to 0 through the DM endpoint after a confirmation, also from the stage where the DM takes over", async () => {
    const release = (name: string): HTMLButtonElement | undefined =>
      [...container.querySelectorAll("button")].find((b) => b.getAttribute("aria-label") === translate("void.releaseFor", "en", { name }));
    const confirm = vi.spyOn(window, "confirm").mockReturnValueOnce(false).mockReturnValueOnce(true);
    await render([character(1, "Zero", 0), character(3, "Turned", TURNING)]);
    expect(release("Zero")).toBeUndefined();
    await act(async () => release("Turned")?.click());
    expect(control.mutate).not.toHaveBeenCalled();
    await act(async () => release("Turned")?.click());
    expect(confirm).toHaveBeenLastCalledWith(translate("void.releaseConfirmFor", "en", { name: "Turned" }));
    expect(control.mutate.mock.calls).toEqual([[{ action: "releaseVoidCorruption", characterId: 3 }]]);
    confirm.mockRestore();
    await render([character(3, "Turned", TURNING)], true);
    expect(release("Turned")).toBeUndefined();
  });

  it("holds the buttons while an action runs, and shows only the value in a locked session", async () => {
    control.isPending = true;
    await render([character(7, "Mira", 1)]);
    expect(button("play.voidUp", "Mira")?.disabled).toBe(true);
    expect(button("play.voidDown", "Mira")?.disabled).toBe(true);
    control.isPending = false;
    await render([character(7, "Mira", 1)], true);
    expect(button("play.voidUp", "Mira")).toBeUndefined();
    expect(container.textContent).toContain(`1/${STAGES.length}`);
  });

  it("shows no Void row in a system without stages", async () => {
    setSystem({ ...original, voidCorruption: { stages: [] } });
    await render([character(7, "Mira", 2)]);
    expect(container.textContent).not.toContain(translate("void.title", "en"));
    expect(button("play.voidUp", "Mira")).toBeUndefined();
    expect(container.textContent).toContain("5/10");
  });
});

describe("PartyPanel HP", () => {
  it("steps HP by one through the DM endpoint", async () => {
    await render([character(7, "Mira", 0, 5)]);
    await act(async () => button("play.hpUp", "Mira")?.click());
    await act(async () => button("play.hpDown", "Mira")?.click());
    expect(control.mutate.mock.calls).toEqual([
      [{ action: "updateHp", characterId: 7, delta: 1 }],
      [{ action: "updateHp", characterId: 7, delta: -1 }],
    ]);
  });

  it("does not lower at 0 or raise at max HP, and holds the buttons while an action runs", async () => {
    await render([character(1, "Down", 0, 0), character(2, "Full", 0, 10)]);
    expect(button("play.hpDown", "Down")?.disabled).toBe(true);
    expect(button("play.hpUp", "Down")?.disabled).toBe(false);
    expect(button("play.hpUp", "Full")?.disabled).toBe(true);
    expect(button("play.hpDown", "Full")?.disabled).toBe(false);
    control.isPending = true;
    await render([character(7, "Mira", 0, 5)]);
    expect(button("play.hpUp", "Mira")?.disabled).toBe(true);
    expect(button("play.hpDown", "Mira")?.disabled).toBe(true);
  });
});
