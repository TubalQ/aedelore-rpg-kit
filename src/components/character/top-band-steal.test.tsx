// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { CharacterDataSchema } from "@/lib/schemas/character";
import { activeSystem } from "@/systems";
import { setSystem } from "@/systems/runtime";
import { useLocaleStore } from "@/stores/locale-store";
import type { StealRules } from "@/systems/types";
import { TopBandSteal } from "./top-band-steal";

// The band's steal button shows only for the owner of a character in a
// campaign with the skill the game's steal rules name, and a spent try shows
// on it.

const steal: StealRules = {
  skill: "Sleight of Hand",
  against: "Perception",
  minSkill: 1,
  dcBase: 10,
  dcMin: 13,
  bonusAttribute: "Dexterity",
  bonusDivisor: 2,
  bonusClasses: ["Rogue"],
};

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  useLocaleStore.setState({ locale: "sv" });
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

const sheet = (over: Record<string, unknown> = {}) => CharacterDataSchema.parse({ skills: { "Sleight of Hand": 1 }, ...over });
const render = (data = sheet(), canUse = true) =>
  act(async () =>
    root.render(
      <QueryClientProvider client={new QueryClient()}>
        <TopBandSteal characterId={1} data={data} canUse={canUse} flush={async () => true} />
      </QueryClientProvider>,
    ),
  );

describe("TopBandSteal", () => {
  it("shows the button for the owner with the skill", async () => {
    await render();
    expect(container.textContent).toContain("Stjäl från följeslagarna");
    expect(container.textContent).not.toContain("Försöket är gjort");
  });

  it("has no button without the skill, outside a campaign, for the DM on a player's sheet, or in a game without steal rules", async () => {
    await render(sheet({ skills: {} }));
    expect(container.textContent).toBe("");
    await render(sheet(), false);
    expect(container.textContent).toBe("");
    setSystem({ ...activeSystem, rules: { ...activeSystem.rules, steal: undefined } });
    await render();
    expect(container.textContent).toBe("");
  });

  it("says on the button when the try is spent", async () => {
    await render(sheet({ stealing: { targetId: 2, opened: false, done: true } }));
    expect(container.textContent).toContain("Försöket är gjort till nästa långa vila");
  });

  it("counts a bag opened before the time limit (no openedAt) as spent, though it is not written so", async () => {
    await render(sheet({ stealing: { targetId: 2, opened: true, done: false } }));
    expect(container.textContent).toContain("Försöket är gjort till nästa långa vila");
  });

  it("shows an open bag as not spent, and as spent once its time runs out, with nothing written", async () => {
    // 5 minutes (the default) from an opening 100 ms short of them.
    const openedAt = new Date(Date.now() - 5 * 60_000 + 100).toISOString();
    await render(sheet({ stealing: { targetId: 2, opened: true, done: false, openedAt } }));
    expect(container.textContent).not.toContain("Försöket är gjort");
    await act(async () => new Promise((r) => setTimeout(r, 300)));
    expect(container.textContent).toContain("Försöket är gjort till nästa långa vila");
  });
});
