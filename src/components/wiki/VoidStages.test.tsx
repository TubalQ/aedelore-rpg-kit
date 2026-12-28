// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { VOID_STAGES } from "@/lib/domain/test-fixtures/void-stages";
import { localizeVoidStage } from "@/lib/domain/void-corruption";
import { translate } from "@/lib/i18n";
import { useLocaleStore } from "@/stores/locale-store";
import { VoidStages } from "./VoidStages";

// The wiki's table of the Void corruption stages, from the game data, in the
// reader's language.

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

const rows = (): string[] => [...container.querySelectorAll("tbody tr")].map((tr) => tr.textContent ?? "");

describe("VoidStages", () => {
  it("lists each stage in order with its boon, Void ability and price, in the reader's language", async () => {
    for (const locale of ["sv", "en"] as const) {
      useLocaleStore.setState({ locale });
      await act(async () => root.render(<VoidStages stages={VOID_STAGES} />));
      expect(rows()).toHaveLength(VOID_STAGES.length);
      VOID_STAGES.forEach((data, i) => {
        const s = localizeVoidStage(data, locale);
        for (const text of [String(i + 1), s.name, s.boon, s.abilityName, s.ability, s.price]) expect(rows()[i]).toContain(text);
      });
      expect(container.querySelector("caption")?.textContent).toBe(translate("void.stages", locale));
    }
  });

  it("says so when the game system has no stages", async () => {
    useLocaleStore.setState({ locale: "en" });
    await act(async () => root.render(<VoidStages stages={[]} />));
    expect(container.textContent).toBe(translate("void.noStages", "en"));
  });
});
