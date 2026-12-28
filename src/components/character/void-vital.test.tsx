// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getSystem, setSystem } from "@/systems/runtime";
import { VOID_STAGES } from "@/lib/domain/test-fixtures/void-stages";
import { translate } from "@/lib/i18n";
import { useLocaleStore } from "@/stores/locale-store";
import { VoidVital } from "./void-vital";

// The Void corruption meter among the vitals at the top of the sheet: one
// segment per stage, the stage's name, and the ladder of every stage in the
// player's language. Only the DM gets the buttons, release included.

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

const meter = (): HTMLElement | null => container.querySelector('[role="meter"]');
const filled = (): number => [...container.querySelectorAll(".cs-pip")].filter((p) => (p as HTMLElement).style.background !== "").length;
const button = (label: string): HTMLButtonElement | undefined =>
  [...container.querySelectorAll("button")].find((b) => b.getAttribute("aria-label") === label);
const ladder = (): HTMLLIElement[] => [...container.querySelectorAll("ol > li")] as HTMLLIElement[];
const current = (): HTMLLIElement | undefined => ladder().find((li) => li.getAttribute("aria-current") === "step");

describe("VoidVital", () => {
  it("shows one segment per stage, and a character at step 0 as untouched, with every stage ahead", async () => {
    await act(async () => root.render(<VoidVital level={0} />));
    expect(container.querySelectorAll(".cs-pip")).toHaveLength(stages.length);
    expect(meter()?.getAttribute("aria-valuenow")).toBe("0");
    expect(meter()?.getAttribute("aria-valuemax")).toBe(String(stages.length));
    expect(container.textContent).toContain(translate("void.untouched", "sv"));
    expect(ladder()).toHaveLength(stages.length);
    expect(current()).toBeUndefined();
  });

  it("names each stage on its segment", async () => {
    await act(async () => root.render(<VoidVital level={0} />));
    const titles = [...container.querySelectorAll(".cs-pip")].map((p) => p.getAttribute("title"));
    expect(titles).toEqual(stages.map((s) => s.labelSv));
  });

  it("shows the stage's name, and the ladder of all stages with the current one marked and open", async () => {
    await act(async () => root.render(<VoidVital level={2} />));
    const second = stages[1];
    expect(filled()).toBe(2);
    expect(container.textContent).toContain(second.labelSv);
    expect(meter()?.getAttribute("aria-valuetext")).toBe(`${translate("void.step", "sv", { step: 2, max: stages.length })}: ${second.labelSv}`);

    expect(ladder().indexOf(current()!)).toBe(1);
    expect(current()?.querySelector("details")?.open).toBe(true);
    const text = current()?.textContent ?? "";
    for (const part of [second.boonSv, second.priceSv, second.abilityNameSv, second.abilitySv]) expect(text).toContain(part);
  });

  it("shows the English texts for an English player", async () => {
    useLocaleStore.setState({ locale: "en" });
    await act(async () => root.render(<VoidVital level={1} />));
    expect(container.textContent).toContain(stages[0].labelEn);
    expect(current()?.textContent).toContain(stages[0].boon);
    expect(current()?.textContent).toContain(stages[0].price);
    expect(container.textContent).not.toContain(stages[0].priceSv as string);
  });

  it("gives the owner no buttons to change it, and says that only the DM changes the meter", async () => {
    await act(async () => root.render(<VoidVital level={1} />));
    expect(button(translate("void.lower", "sv"))).toBeUndefined();
    expect(button(translate("void.raise", "sv"))).toBeUndefined();
    expect(container.textContent).toContain(`1/${stages.length}`);
    expect(container.textContent).toContain(translate("void.dmOnly", "sv"));
  });

  it("gives the DM a button to raise and one to lower, stopped at the ends", async () => {
    const onAdjust = vi.fn();
    await act(async () => root.render(<VoidVital level={0} dmAdjust={{ onAdjust, onRelease: vi.fn(), pending: false }} />));
    expect(button(translate("void.lower", "sv"))?.disabled).toBe(true);
    await act(async () => button(translate("void.raise", "sv"))?.click());
    expect(onAdjust).toHaveBeenCalledWith(1);

    await act(async () => root.render(<VoidVital level={2} dmAdjust={{ onAdjust, onRelease: vi.fn(), pending: false }} />));
    await act(async () => button(translate("void.lower", "sv"))?.click());
    expect(onAdjust).toHaveBeenLastCalledWith(-1);
    expect(container.textContent).not.toContain(translate("void.dmOnly", "sv"));
  });

  it("stops both buttons while a change is on its way", async () => {
    await act(async () => root.render(<VoidVital level={1} dmAdjust={{ onAdjust: vi.fn(), onRelease: vi.fn(), pending: true }} />));
    expect(button(translate("void.lower", "sv"))?.disabled).toBe(true);
    expect(button(translate("void.raise", "sv"))?.disabled).toBe(true);
  });

  it("from the stage where the DM takes over, the DM can raise no more and lower no more", async () => {
    const onAdjust = vi.fn();
    const turning = stages.findIndex((s) => s.gmTakesOver) + 1;
    await act(async () => root.render(<VoidVital level={turning - 1} dmAdjust={{ onAdjust, onRelease: vi.fn(), pending: false }} />));
    expect(button(translate("void.lower", "sv"))?.disabled).toBe(false);
    expect(container.textContent).not.toContain(translate("void.final", "sv"));
    await act(async () => root.render(<VoidVital level={turning} dmAdjust={{ onAdjust, onRelease: vi.fn(), pending: false }} />));
    expect(button(translate("void.lower", "sv"))?.disabled).toBe(true);
    expect(button(translate("void.raise", "sv"))?.disabled).toBe(turning === stages.length);
    expect(container.textContent).toContain(translate("void.final", "sv"));
  });

  it("gives the DM a release button from step 1 on, also at the stage where the DM takes over, after a confirmation", async () => {
    const onRelease = vi.fn();
    const release = (): HTMLButtonElement | undefined => [...container.querySelectorAll("button")].find((b) => b.textContent === translate("void.release", "sv"));
    const confirm = vi.spyOn(window, "confirm");
    await act(async () => root.render(<VoidVital level={0} dmAdjust={{ onAdjust: vi.fn(), onRelease, pending: false }} />));
    expect(release()).toBeUndefined();

    const turning = stages.findIndex((s) => s.gmTakesOver) + 1;
    await act(async () => root.render(<VoidVital level={turning} dmAdjust={{ onAdjust: vi.fn(), onRelease, pending: false }} />));
    expect(button(translate("void.lower", "sv"))?.disabled).toBe(true);
    confirm.mockReturnValueOnce(false);
    await act(async () => release()?.click());
    expect(onRelease).not.toHaveBeenCalled();
    confirm.mockReturnValueOnce(true);
    await act(async () => release()?.click());
    expect(confirm).toHaveBeenLastCalledWith(translate("void.releaseConfirm", "sv"));
    expect(onRelease).toHaveBeenCalledTimes(1);
    confirm.mockRestore();

    await act(async () => root.render(<VoidVital level={turning} />));
    expect(release()).toBeUndefined();
  });

  it("reads a stored step above the stages as the last stage", async () => {
    await act(async () => root.render(<VoidVital level={9} />));
    expect(meter()?.getAttribute("aria-valuenow")).toBe(String(stages.length));
    expect(container.textContent).toContain(stages[stages.length - 1].labelSv);
  });

  it("shows nothing in a system without stages", async () => {
    setSystem({ ...original, voidCorruption: { stages: [] } });
    await act(async () => root.render(<VoidVital level={3} />));
    expect(container.innerHTML).toBe("");
  });
});
