// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { CharacterDataSchema } from "@/lib/schemas/character";
import { ATTRIBUTE_NAMES, getSkillsForAttribute } from "@/lib/domain/attributes";
import type { CampaignCharacter } from "@/lib/db/queries/campaigns";
import { tAttr, tSkill, translate } from "@/lib/i18n";
import { useLocaleStore } from "@/stores/locale-store";
import { DmBuildView } from "./dm-build-view";

// The DM's build view clamped "+" to the creation cap (lowering stats
// bought with XP) and saved every stat from its snapshot. It now saves only
// what the DM changed, as deltas.

const ATTR = ATTRIBUTE_NAMES[0];
const OTHER = ATTRIBUTE_NAMES[1];
const SKILL = getSkillsForAttribute(ATTR)[0];

let container: HTMLDivElement;
let root: Root;
let actions: Record<string, unknown>[];

function character(): CampaignCharacter {
  return {
    id: 7,
    name: "Mira",
    playerName: "Player",
    playerId: "p1",
    data: CharacterDataSchema.parse({ attributes: { [ATTR]: 5, [OTHER]: 2 }, skills: { [SKILL]: 4 } }),
    xp: 60,
    xpSpent: 20,
    raceClassLocked: true,
    attributesLocked: true,
    abilitiesLocked: true,
    isOwn: false,
  };
}

const button = (label: string): HTMLButtonElement => {
  const b = Array.from(container.querySelectorAll("button")).find((el) => el.getAttribute("aria-label") === label || el.textContent?.trim() === label);
  if (!b) throw new Error(`no button ${label}`);
  return b;
};
const click = (el: HTMLElement): Promise<void> => act(async () => el.click());

beforeEach(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  actions = [];
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => root.render(<DmBuildView char={character()} onAction={(a) => actions.push(a)} isPending={false} />));
  await click(button("Edit"));
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  useLocaleStore.setState({ locale: "en" });
});

describe("DmBuildView", () => {
  it("raises a stat bought past the creation cap instead of lowering it, and saves only that change", async () => {
    await click(button(`Increase ${ATTR}`));
    await click(button("Save"));
    expect(actions).toEqual([{ action: "adjustStats", characterId: 7, attributes: { [ATTR]: 1 }, skills: {} }]);
  });

  it("lowers by one from the stored value", async () => {
    await click(button(`Decrease ${ATTR}`));
    await click(button(`Decrease ${SKILL}`));
    await click(button("Save"));
    expect(actions).toEqual([{ action: "adjustStats", characterId: 7, attributes: { [ATTR]: -1 }, skills: { [SKILL]: -1 } }]);
  });

  it("saves nothing when nothing changed, and nothing that was changed back", async () => {
    await click(button(`Increase ${OTHER}`));
    await click(button(`Decrease ${OTHER}`));
    await click(button("Save"));
    expect(actions).toEqual([]);
  });
});

describe("DmBuildView equipped weapons", () => {
  const withWeapons = (weapons: { name: string; damage: string; bonus: string }[]): CampaignCharacter => {
    const c = character();
    return { ...c, data: CharacterDataSchema.parse({ ...c.data, equippedWeapons: weapons.map((w) => ({ ...w, range: "1", break: 0 })) }) };
  };
  const chips = (): string[] => {
    const heading = Array.from(container.querySelectorAll("span")).find((el) => el.textContent === "Equipped weapons");
    return Array.from(heading?.nextElementSibling?.children ?? []).map((el) => el.textContent ?? "");
  };

  it("shows damage and bonus, and leaves out the empty one without a lone plus or comma", async () => {
    await act(async () =>
      root.render(
        <DmBuildView
          char={withWeapons([
            { name: "Blade", damage: "1d6", bonus: "2" },
            { name: "Test blade", damage: "1d6", bonus: "" },
            { name: "Sling", damage: "", bonus: "+1" },
            { name: "Stick", damage: "", bonus: " " },
          ])}
          onAction={() => {}}
          isPending={false}
        />,
      ),
    );
    expect(chips()).toEqual(["Blade (1d6, +2)", "Test blade (1d6)", "Sling (+1)", "Stick"]);
  });
});

describe("DmBuildView in Swedish", () => {
  // With Swedish chosen, Manage showed Strength and Athletics in English: the
  // attributes and skills are named by their labels in the game data.
  const labels = (): string[] => Array.from(container.querySelectorAll("span")).map((el) => el.firstChild?.textContent ?? "");

  it("names the attributes and skills, also on the buttons, in the reader's language", async () => {
    await act(async () => useLocaleStore.setState({ locale: "sv" }));
    const attr = tAttr(ATTR, "sv");
    const skill = tSkill(SKILL, "sv");
    expect(attr).not.toBe(ATTR);
    expect(skill).not.toBe(SKILL);
    expect(labels()).toContain(attr);
    expect(labels()).toContain(skill);
    expect(labels()).not.toContain(ATTR);
    expect(labels()).not.toContain(SKILL);
    await click(button(`${translate("common.increase", "sv")} ${attr}`));
    await click(button(`${translate("common.decrease", "sv")} ${skill}`));
    await click(button(translate("dmBuild.save", "sv")));
    expect(actions).toEqual([{ action: "adjustStats", characterId: 7, attributes: { [ATTR]: 1 }, skills: { [SKILL]: -1 } }]);
  });

  it("names them the same way when the DM is not editing", async () => {
    await act(async () => useLocaleStore.setState({ locale: "sv" }));
    await click(button(translate("dmBuild.cancel", "sv")));
    expect(labels()).toContain(tAttr(ATTR, "sv"));
    expect(labels()).toContain(tSkill(SKILL, "sv"));
    expect(labels()).not.toContain(ATTR);
  });
});
