// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { getSystem, setSystem } from "@/systems/runtime";
import type { VoidStageData } from "@/systems/types";
import { CharacterDataSchema } from "@/lib/schemas/character";
import { ATTRIBUTE_NAMES, getSkillsForAttribute } from "@/lib/domain/attributes";
import type { CampaignCharacter } from "@/lib/db/queries/campaigns";
import { DmBuildView } from "@/components/campaign/dm-build-view";
import { AttributesSection } from "./attributes";

// The Void corruption stages' stat bonuses are counted into the totals,
// and every view that says where a stat's bonuses come from names Void.

const original = getSystem();
const ATTR = ATTRIBUTE_NAMES[0];
const SKILL = getSkillsForAttribute(ATTR)[0];
const stage = (name: string, bonuses: string[]): VoidStageData => ({ name, description: "", boon: "", abilityName: "", ability: "", price: "", bonuses });
const STAGES = [stage("One", [`+2 ${SKILL}`]), stage("Two", [`+2 ${ATTR}`])];

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  setSystem({ ...original, voidCorruption: { stages: STAGES } });
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  setSystem(original);
});

const data = (voidCorruption: number) => CharacterDataSchema.parse({ voidCorruption, attributes: { [ATTR]: 1 }, skills: { [SKILL]: 1 } });

async function sheet(voidCorruption: number): Promise<void> {
  await act(async () =>
    root.render(
      <QueryClientProvider client={new QueryClient()}>
        <AttributesSection characterId={1} data={data(voidCorruption)} locked={false} xpPointsAvailable={0} onChange={() => {}} />
      </QueryClientProvider>,
    ),
  );
  const head = Array.from(container.querySelectorAll("button")).find((b) => b.textContent === ATTR);
  await act(async () => head?.click());
}

const value = (label: string): string | undefined =>
  Array.from(container.querySelectorAll("button"))
    .find((b) => b.getAttribute("aria-label") === `Increase ${label}`)
    ?.previousElementSibling?.textContent ?? undefined;

describe("Void bonuses on the sheet's attributes", () => {
  it("count into the attribute and the skill, and name Void as their source", async () => {
    await sheet(2);
    expect(value(ATTR)).toBe("3");
    expect(value(SKILL)).toBe("3");
    const voidTags = Array.from(container.querySelectorAll("span")).filter((s) => s.textContent?.startsWith("Void "));
    expect(voidTags.map((s) => s.textContent)).toEqual(["Void +2", "Void +2"]);
  });

  it("show nothing before the first stage", async () => {
    await sheet(0);
    expect(value(ATTR)).toBe("1");
    expect(container.textContent).not.toContain("Void +");
  });
});

describe("Void bonuses in the DM's build view", () => {
  it("count into the totals and name Void", async () => {
    const char: CampaignCharacter = {
      id: 7,
      name: "Mira",
      playerName: "Player",
      playerId: "p1",
      data: data(2),
      xp: 0,
      xpSpent: 0,
      raceClassLocked: true,
      attributesLocked: true,
      abilitiesLocked: true,
    isOwn: false,
    };
    await act(async () => root.render(<DmBuildView char={char} onAction={() => {}} isPending={false} />));
    const tags = Array.from(container.querySelectorAll("span")).filter((s) => s.textContent?.startsWith("Void "));
    expect(tags.map((s) => s.textContent)).toEqual(["Void +2", "Void +2"]);
  });
});
