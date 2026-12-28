// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { translate } from "@/lib/i18n";
import { newEnemy, type EncounterEnemy } from "@/lib/schemas/session";
import type { CreaturesData } from "@/hooks/useCreatures";
import { creatureRevision } from "@/lib/session/enemy-template";
import { useLocaleStore } from "@/stores/locale-store";

// "From the stash/bestiary" in a scene's combat tab: copies of a template or
// a creature, numbered after the encounter's enemies, with full HP. The
// bestiary is left out when the system has no creatures (the kit).

let bestiary: CreaturesData | null = null;
const text = { t: (k: Parameters<typeof translate>[0], v?: Record<string, string | number>) => translate(k, "en", v), locale: "en" as const };

vi.mock("@/hooks/useEnemySources", () => ({
  useEnemySources: () => ({
    templates: [{ id: 3, updatedAt: "2026-11-27T10:00:00.000Z", data: { name: "Sentry", maxHp: 12, role: "Guard", disposition: "", armor: "", weapon: "Spear", atkBonus: "+2", dmg: "1d8", notes: "" } }],
    bestiary,
    text,
    lookup: { template: () => null, creature: () => null, creaturesAt: null },
    loading: false,
  }),
}));

const { EnemyPickDialog } = await import("./enemy-pick-dialog");

let container: HTMLDivElement;
let root: Root;
let added: EncounterEnemy[] = [];

async function open(existing: EncounterEnemy[] = []): Promise<void> {
  await act(async () =>
    root.render(<EnemyPickDialog campaignId={1} encounterName="Bridge" existing={existing} onAdd={(e) => (added = e)} onClose={() => {}} />),
  );
}
const button = (label: string): HTMLButtonElement =>
  [...container.querySelectorAll<HTMLButtonElement>("button")].find((b) => b.textContent?.includes(label))!;
const click = (el: HTMLElement) => act(async () => el.click());
async function setCount(n: number): Promise<void> {
  const input = container.querySelector<HTMLInputElement>('input[type="number"]')!;
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
  await act(async () => {
    setter.call(input, String(n));
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  added = [];
  bestiary = null;
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  useLocaleStore.setState({ locale: "en" });
});

describe("EnemyPickDialog", () => {
  it("adds numbered copies of a campaign template after the enemies already there", async () => {
    await open([newEnemy({ name: "Sentry" })]);
    await click(button("Sentry"));
    await setCount(2);
    await click(button("Add"));
    expect(added.map((e) => [e.name, e.hp, e.templateId])).toEqual([["Sentry 2", 12, 3], ["Sentry 3", 12, 3]]);
  });

  it("hides the bestiary when the system has no creatures", async () => {
    bestiary = { creatures: [], tiers: [], morales: [], swarmSize: null, updatedAt: null };
    await open();
    expect(button("Bestiary")).toBeUndefined();
  });

  it("adds creatures from the bestiary with their stat row and slug", async () => {
    bestiary = {
      creatures: [{ slug: "ash-hound", name: "Ash Hound", tier: "t1", swarmTier: null, hp: 20, armor: null, attacks: [{ name: "Bite", atk: 3, damage: "1d6", range: null, note: null }], reactions: { dodge: 1, parry: 0, toughness: 2, block: null }, traits: [], morale: "", victory: null }],
      tiers: [{ id: "t1", labelSv: "Vanlig", labelEn: "Common", hp: null, armorHp: null, atk: null, damage: null, dodge: null, parry: null, toughness: null }],
      morales: [],
      swarmSize: null,
      updatedAt: "2026-11-27T09:00:00.000Z",
    };
    await open();
    await click(button("Bestiary"));
    await click(button("Ash Hound"));
    await click(button("Add"));
    expect(added).toHaveLength(1);
    expect(added[0]).toMatchObject({ name: "Ash Hound", hp: 20, maxHp: 20, role: "Common", atkBonus: "+3", creature: "ash-hound", templateAt: "2026-11-27T09:00:00.000Z" });
    expect(added[0].creatureRev).toBe(creatureRevision(bestiary.creatures[0]));
  });
  it("names a creature in the DM's language and finds it by either name or its slug", async () => {
    const hound = { slug: "ash-hound", name: "Ash Hound", nameSv: "Askhund", tier: "t1", swarmTier: null, hp: 20, armor: null, attacks: [], reactions: { dodge: 1, parry: 0, toughness: 2, block: null }, traits: [], morale: "", victory: null };
    bestiary = { creatures: [hound, { ...hound, slug: "bog-rat", name: "Bog Rat", nameSv: undefined }], tiers: [], morales: [], swarmSize: null, updatedAt: null };
    const rows = () => [...container.querySelectorAll("li button span:first-child")].map((n) => n.textContent);
    const search = async (q: string) => {
      const input = container.querySelector<HTMLInputElement>('input[type="search"]')!;
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
      await act(async () => {
        setter.call(input, q);
        input.dispatchEvent(new Event("input", { bubbles: true }));
      });
    };
    useLocaleStore.setState({ locale: "sv" });
    await open();
    await click(button(translate("plan.enemySourceBestiary", "sv")));
    expect(rows()).toEqual(["Askhund", "Bog Rat"]);
    await search("ash");
    expect(rows()).toEqual(["Askhund"]);
    await search("bog-r");
    expect(rows()).toEqual(["Bog Rat"]);
    await act(async () => useLocaleStore.setState({ locale: "en" }));
    await search("askh");
    expect(rows()).toEqual(["Ash Hound"]);
  });
  it("lists the creatures in the order of the names shown", async () => {
    const base = { tier: "t1", swarmTier: null, hp: 5, armor: null, attacks: [], reactions: { dodge: 0, parry: 0, toughness: 0, block: null }, traits: [], morale: "", victory: null };
    bestiary = {
      creatures: [
        { ...base, slug: "alley-cat", name: "Alley Cat", nameSv: "Nattkatt" },
        { ...base, slug: "basilisk", name: "Basilisk", nameSv: "Basilisk" },
        { ...base, slug: "oak-sprite", name: "Oak Sprite", nameSv: "Ekande" },
        { ...base, slug: "ogre", name: "Ogre", nameSv: "Ögonjätte" },
      ],
      tiers: [],
      morales: [],
      swarmSize: null,
      updatedAt: null,
    };
    const rows = () => [...container.querySelectorAll("li button span:first-child")].map((n) => n.textContent);
    useLocaleStore.setState({ locale: "sv" });
    await open();
    await click(button(translate("plan.enemySourceBestiary", "sv")));
    expect(rows()).toEqual(["Basilisk", "Ekande", "Nattkatt", "Ögonjätte"]);
    await act(async () => useLocaleStore.setState({ locale: "en" }));
    expect(rows()).toEqual(["Alley Cat", "Basilisk", "Oak Sprite", "Ogre"]);
  });
});
