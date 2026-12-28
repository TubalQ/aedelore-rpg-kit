// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CharacterDataSchema } from "@/lib/schemas/character";
import { activeSystem } from "@/systems";
import { translate } from "@/lib/i18n";
import { getSystem, setSystem } from "@/systems/runtime";
import { useLocaleStore } from "@/stores/locale-store";
import type { RulesDefinition } from "@/systems/types";
import { TopBandRest } from "./top-band-rest";

// The band's rest buttons ask first, showing what the rest gives (the
// HP roll still to come) or why the character cannot rest, and a game
// without rests has none.

const rest: NonNullable<RulesDefinition["rest"]> = {
  short: { hpDice: "1D6", hpFull: false, arcanaGain: 2, arcanaFull: false, weakenedDown: 1, weakenedClear: false, refillTransforms: false, note: "An hour.", noteSv: "En timme." },
  long: { hpDice: "", hpFull: true, arcanaGain: 0, arcanaFull: true, weakenedDown: 0, weakenedClear: true, refillTransforms: true },
  bleedingBlocks: true,
};

let container: HTMLDivElement;
let root: Root;

const withRules = (r: RulesDefinition["rest"]) => setSystem({ ...activeSystem, rules: { ...activeSystem.rules, willpower: { ...activeSystem.rules.willpower, max: 3, longRestGain: 1 }, rest: r } });

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  useLocaleStore.setState({ locale: "sv" });
  withRules(rest);
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  setSystem(activeSystem);
});

const sheet = (over: Record<string, unknown> = {}) => CharacterDataSchema.parse({ hp: 5, maxHp: 14, arcana: 3, maxArcana: 16, weakened: 3, willpower: 1, ...over });
const byText = (text: string): HTMLButtonElement => {
  const b = Array.from(document.querySelectorAll("button")).find((x) => x.textContent?.trim() === text);
  if (!b) throw new Error(`no button ${text}`);
  return b;
};

describe("TopBandRest", () => {
  it("shows the rest's note in a further language", async () => {
    setSystem({ ...getSystem(), texts: { rules: { es: { "An hour.": "Una hora." } } } });
    useLocaleStore.setState({ locale: "es" });
    await act(async () => root.render(<TopBandRest data={sheet()} rest={{ pending: false, rest: async () => true }} />));
    await act(async () => byText(translate("rest.short", "es")).click());
    expect(document.querySelector('[role="dialog"]')?.textContent).toContain("Una hora.");
  });

  it("asks before a short rest, lists what it gives, and rests on confirm", async () => {
    const restFn = vi.fn(async () => true);
    await act(async () => root.render(<TopBandRest data={sheet()} rest={{ pending: false, rest: restFn }} />));
    await act(async () => byText("Kort vila").click());
    const dialog = document.querySelector('[role="dialog"]');
    expect(dialog?.textContent).toContain("En timme.");
    expect(dialog?.textContent).toContain("HP 5 → 5 + 1D6 (högst 14)");
    expect(dialog?.textContent).toContain("Arcana 3 → 5");
    expect(dialog?.textContent).toContain("Försvagad 3 → 2");
    await act(async () => byText("Vila").click());
    expect(restFn).toHaveBeenCalledWith("short");
    expect(document.querySelector('[role="dialog"]')).toBeNull();
  });

  it("shows a long rest's Willpower and says why a bleeding character cannot rest, without a rest button", async () => {
    await act(async () => root.render(<TopBandRest data={sheet()} rest={{ pending: false, rest: async () => true }} />));
    await act(async () => byText("Lång vila").click());
    expect(document.querySelector('[role="dialog"]')?.textContent).toContain("Viljestyrka 1 → 2");

    await act(async () => root.render(<TopBandRest data={sheet({ bleed: 1 })} rest={{ pending: false, rest: async () => true }} />));
    expect(document.querySelector('[role="alert"]')?.textContent).toContain("blöder");
    expect(Array.from(document.querySelectorAll("button")).some((b) => b.textContent?.trim() === "Vila")).toBe(false);
  });

  it("says a long rest gives back a spent try at stealing, also when it restores nothing else", async () => {
    const rested = { hp: 14, arcana: 16, weakened: 0, willpower: 3 };
    await act(async () => root.render(<TopBandRest data={sheet({ ...rested, stealing: { targetId: 2, opened: true, done: true } })} rest={{ pending: false, rest: async () => true }} />));
    await act(async () => byText("Lång vila").click());
    const dialog = document.querySelector('[role="dialog"]');
    expect(dialog?.textContent).toContain("Ett nytt försök att stjäla");
    expect(dialog?.textContent).not.toContain("Inget att återställa");

    await act(async () => root.render(<TopBandRest data={sheet(rested)} rest={{ pending: false, rest: async () => true }} />));
    expect(document.querySelector('[role="dialog"]')?.textContent).toContain("Inget att återställa");
  });

  it("counts a bag whose time ran out as a spent try a long rest gives back, though it is not written so", async () => {
    const rested = { hp: 14, arcana: 16, weakened: 0, willpower: 3 };
    const ranOut = { targetId: 2, opened: true, done: false, openedAt: new Date(Date.now() - 6 * 60_000).toISOString() };
    await act(async () => root.render(<TopBandRest data={sheet({ ...rested, stealing: ranOut })} rest={{ pending: false, rest: async () => true }} />));
    await act(async () => byText("Lång vila").click());
    expect(document.querySelector('[role="dialog"]')?.textContent).toContain("Ett nytt försök att stjäla");

    const timeLeft = { ...ranOut, openedAt: new Date().toISOString() };
    await act(async () => root.render(<TopBandRest data={sheet({ ...rested, stealing: timeLeft })} rest={{ pending: false, rest: async () => true }} />));
    expect(document.querySelector('[role="dialog"]')?.textContent).not.toContain("Ett nytt försök att stjäla");
  });

  it("has no buttons in a game without rests", async () => {
    withRules(undefined);
    await act(async () => root.render(<TopBandRest data={sheet()} rest={{ pending: false, rest: async () => true }} />));
    expect(container.querySelectorAll("button")).toHaveLength(0);
  });
  it("greys Long rest out while it waits for the DM, and leaves Short rest as it is", async () => {
    await act(async () => root.render(<TopBandRest data={sheet()} rest={{ pending: false, rest: async () => true }} longWaits />));
    const long = Array.from(document.querySelectorAll("button")).find((b) => b.textContent?.includes("Lång vila"));
    expect(long?.disabled).toBe(true);
    expect(long?.textContent).toContain("Väntar på DM:n");
    expect(byText("Kort vila").disabled).toBe(false);
  });
});
