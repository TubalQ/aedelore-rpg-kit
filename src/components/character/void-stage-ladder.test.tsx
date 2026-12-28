// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { getSystem, setSystem } from "@/systems/runtime";
import type { VoidStageData } from "@/systems/types";
import { VOID_STAGES } from "@/lib/domain/test-fixtures/void-stages";
import { ATTRIBUTE_NAMES } from "@/lib/domain/attributes";
import { tAttr } from "@/lib/i18n/game-terms";
import { translate } from "@/lib/i18n";
import { useLocaleStore } from "@/stores/locale-store";
import type { CountedVoidBonuses } from "@/lib/domain/bonus-calc";
import { VoidStageLadder } from "./void-stage-ladder";

// The sheet shows every stage of Void corruption, so the player sees
// what each step brings before it comes: name, description, boon, the stat
// bonuses counted on their own, Void ability and price, in the viewer's
// language. The whole ladder folds closed so the top band stays short.
// Whether a stage is reached, current or ahead is said in words, and the
// current one is aria-current and open once the ladder is.

let container: HTMLDivElement;
let root: Root;
const original = getSystem();
const [A, B] = ATTRIBUTE_NAMES;
const STAGES: VoidStageData[] = VOID_STAGES.map((s, i) => ({ ...s, bonuses: i === 0 ? [`+2 ${A}`] : i === 1 ? [`+1 ${B}`] : [] }));

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  setSystem({ ...original, voidCorruption: { stages: STAGES } });
  useLocaleStore.setState({ locale: "sv" });
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  setSystem(original);
});

const render = (step: number, stages: readonly VoidStageData[] = STAGES, bonuses?: CountedVoidBonuses): Promise<void> =>
  act(async () => root.render(<VoidStageLadder stages={stages} step={step} bonuses={bonuses} />));
const ladder = (): HTMLDetailsElement | null => container.querySelector(":scope > details");
const items = (): HTMLLIElement[] => [...container.querySelectorAll(":scope > details > div > ol > li")] as HTMLLIElement[];
const summary = (li: HTMLLIElement): string => li.querySelector("summary")?.textContent ?? "";

describe("VoidStageLadder", () => {
  it("lists every stage in order as an ordered list, in one fold that starts closed", async () => {
    await render(2);
    expect(ladder()?.open).toBe(false);
    expect(ladder()?.querySelector(":scope > summary")?.textContent).toBe(translate("void.stages", "sv"));
    await render(0);
    expect(items().map(summary)).toEqual(STAGES.map((s, i) => `${i + 1}. ${s.labelSv}${translate("void.statusAhead", "sv")}`));
    expect(container.querySelector('[aria-current]')).toBeNull();
  });

  it("says in words which stages are reached, which is current and which are ahead, and opens only the current one", async () => {
    await render(2);
    const status = items().map((li) => li.querySelector("summary > span:last-child")?.textContent);
    expect(status).toEqual([
      translate("void.statusReached", "sv"),
      translate("void.statusCurrent", "sv"),
      translate("void.statusAhead", "sv"),
      translate("void.statusAhead", "sv"),
    ]);
    expect(items().map((li) => li.getAttribute("aria-current"))).toEqual([null, "step", null, null]);
    expect(items().map((li) => li.querySelector("details")?.open)).toEqual([false, true, false, false]);
  });

  it("gives each stage its description, boon, Void ability and price, also the stages ahead", async () => {
    await render(1);
    STAGES.forEach((s, i) => {
      const text = items()[i].textContent ?? "";
      for (const part of [s.descriptionSv, s.boonSv, s.abilityNameSv, s.abilitySv, s.priceSv]) expect(text).toContain(part);
    });
  });

  it("shows each stage's own stat bonuses with the stat's name in the viewer's language, and the bonuses the step has now", async () => {
    await render(2);
    const bonusLabel = translate("void.bonuses", "sv");
    expect(items()[0].textContent).toContain(`${bonusLabel}+2 ${tAttr(A, "sv")}`);
    expect(items()[1].textContent).toContain(`${bonusLabel}+1 ${tAttr(B, "sv")}`);
    expect(items()[2].textContent).not.toContain(bonusLabel);
    expect(container.textContent).toContain(`${translate("void.bonusesNow", "sv")}: +2 ${tAttr(A, "sv")}, +1 ${tAttr(B, "sv")}`);
  });

  it("shows a visible expand cue on the fold and on every stage, and hides the native marker", async () => {
    await render(1);
    const summaries = [...container.querySelectorAll("summary")];
    expect(summaries).toHaveLength(STAGES.length + 1);
    for (const s of summaries) {
      expect(s.querySelector("svg[aria-hidden='true']")).not.toBeNull();
      expect(s.className).toContain("list-none");
    }
  });

  it("shows the bonuses the stats count now and says which ones an active form sets aside", async () => {
    await render(2, STAGES, { counted: [`+1 ${B}`], overridden: [`+2 ${A}`] });
    expect(container.textContent).toContain(`${translate("void.bonusesNow", "sv")}: +1 ${tAttr(B, "sv")}`);
    expect(container.textContent).toContain(translate("void.formOverrides", "sv", { bonuses: `+2 ${tAttr(A, "sv")}` }));
  });

  it("shows no bonus line before the first stage", async () => {
    await render(0);
    expect(container.textContent).not.toContain(translate("void.bonusesNow", "sv"));
  });

  it("shows the English texts for an English reader", async () => {
    useLocaleStore.setState({ locale: "en" });
    await render(1);
    expect(summary(items()[0])).toBe(`1. ${STAGES[0].labelEn}${translate("void.statusCurrent", "en")}`);
    expect(items()[0].textContent).toContain(STAGES[0].boon);
    expect(container.textContent).not.toContain(STAGES[0].boonSv as string);
  });

  it("shows nothing for a system without stages", async () => {
    await render(0, []);
    expect(container.innerHTML).toBe("");
  });
});
