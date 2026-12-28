// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { getSystem, setSystem } from "@/systems/runtime";
import { VOID_STAGES } from "@/lib/domain/test-fixtures/void-stages";
import { translate } from "@/lib/i18n";
import { useLocaleStore } from "@/stores/locale-store";
import { VoidTakeoverNotice } from "./void-corruption";

// From the stage where the DM takes over, the top of the sheet says so.

let container: HTMLDivElement;
let root: Root;
const original = getSystem();
const stages = VOID_STAGES;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  setSystem({ ...original, voidCorruption: { stages } });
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

describe("VoidTakeoverNotice", () => {
  it("says the DM has taken over from that stage on, and nothing before it", async () => {
    const turning = stages.findIndex((s) => s.gmTakesOver) + 1;
    await act(async () => root.render(<VoidTakeoverNotice name="Arvid" level={turning - 1} />));
    expect(container.textContent).toBe("");
    await act(async () => root.render(<VoidTakeoverNotice name="Arvid" level={turning} />));
    expect(container.textContent).toBe(translate("void.gmTakesOver", "sv", { name: "Arvid" }));
  });
});
