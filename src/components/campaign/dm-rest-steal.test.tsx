// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { CharacterDataSchema } from "@/lib/schemas/character";
import type { CampaignCharacter } from "@/lib/db/queries/campaigns";
import { activeSystem } from "@/systems";
import { setSystem } from "@/systems/runtime";
import { useLocaleStore } from "@/stores/locale-store";
import { translate } from "@/lib/i18n";
import type { StealRules } from "@/systems/types";
import { DmRestStealState } from "./dm-rest-steal";

// The DM's badge for a character's steal try: a bag whose time ran out reads
// as a spent try, whether or not anything has written it so yet.

const steal: StealRules = {
  skill: "Sleight of Hand",
  against: "Perception",
  minSkill: 1,
  dcBase: 10,
  dcMin: 13,
  bonusAttribute: "Dexterity",
  bonusDivisor: 2,
  bonusClasses: ["Rogue"],
  bagOpenMinutes: 5,
};

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  useLocaleStore.setState({ locale: "en" });
  setSystem({ ...activeSystem, rules: { ...activeSystem.rules, steal } });
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  setSystem(activeSystem);
});

const char = (stealing: unknown): CampaignCharacter => ({
  id: 7,
  name: "Mira",
  playerName: "Player",
  playerId: "p1",
  data: CharacterDataSchema.parse({ stealing }),
  xp: 0,
  xpSpent: 0,
  raceClassLocked: false,
  attributesLocked: false,
  abilitiesLocked: false,
  isOwn: false,
});
const render = (stealing: unknown) => act(async () => root.render(<DmRestStealState char={char(stealing)} campaignId={1} onAction={() => {}} isPending={false} />));
const SPENT = translate("campaign.stealSpent", "en");
const OPEN = translate("campaign.stealBagOpen", "en");

describe("DmRestStealState", () => {
  it("shows a bag with time left as open, and as spent once its time runs out", async () => {
    const openedAt = new Date(Date.now() - 5 * 60_000 + 100).toISOString();
    await render({ targetId: 2, opened: true, done: false, openedAt });
    expect(container.textContent).toContain(OPEN);
    await act(async () => new Promise((r) => setTimeout(r, 300)));
    expect(container.textContent).toContain(SPENT);
    expect(container.textContent).not.toContain(OPEN);
  });

  it("shows a bag opened before the time limit (no openedAt) as spent, and a written spent try as spent", async () => {
    await render({ targetId: 2, opened: true, done: false });
    expect(container.textContent).toContain(SPENT);
    await render({ targetId: 2, opened: false, done: true });
    expect(container.textContent).toContain(SPENT);
  });

  it("shows nothing without a try", async () => {
    await render(null);
    expect(container.textContent).toBe("");
  });
});
