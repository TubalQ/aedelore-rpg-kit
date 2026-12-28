// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getSystem, setSystem } from "@/systems/runtime";
import { VOID_STAGES } from "@/lib/domain/test-fixtures/void-stages";
import { translate } from "@/lib/i18n";
import { useLocaleStore } from "@/stores/locale-store";
import { DmVoidControl } from "./dm-void-control";

// The DM panel raises and lowers the Void corruption step by one, and names the
// stage in the DM's language. From the stage where the DM takes over it does
// not lower.

let container: HTMLDivElement;
let root: Root;
const original = getSystem();
const stages = VOID_STAGES;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  setSystem({ ...original, voidCorruption: { stages } });
  useLocaleStore.setState({ locale: "en" });
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  setSystem(original);
});

const button = (key: "void.raise" | "void.lower"): HTMLButtonElement | undefined =>
  [...container.querySelectorAll("button")].find((b) => b.getAttribute("aria-label") === translate(key, "en"));

describe("DmVoidControl", () => {
  it("shows the step and the stage, and sends +1 and -1", async () => {
    const onAdjust = vi.fn();
    await act(async () => root.render(<DmVoidControl level={3} disabled={false} onAdjust={onAdjust} />));
    expect(container.textContent).toContain(`3/${stages.length}`);
    expect(container.textContent).toContain(stages[2].labelEn);
    await act(async () => button("void.raise")?.click());
    await act(async () => button("void.lower")?.click());
    expect(onAdjust.mock.calls).toEqual([[1], [-1]]);
  });

  it("stops at the ends and while an action runs", async () => {
    await act(async () => root.render(<DmVoidControl level={0} disabled={false} onAdjust={() => {}} />));
    expect(button("void.lower")?.disabled).toBe(true);
    expect(button("void.raise")?.disabled).toBe(false);
    await act(async () => root.render(<DmVoidControl level={stages.length} disabled={false} onAdjust={() => {}} />));
    expect(button("void.raise")?.disabled).toBe(true);
    await act(async () => root.render(<DmVoidControl level={1} disabled onAdjust={() => {}} />));
    expect(button("void.raise")?.disabled).toBe(true);
    expect(button("void.lower")?.disabled).toBe(true);
  });

  it("does not lower from the stage where the DM takes over, and says why", async () => {
    const turning = stages.findIndex((s) => s.gmTakesOver) + 1;
    await act(async () => root.render(<DmVoidControl level={turning - 1} disabled={false} onAdjust={() => {}} />));
    expect(button("void.lower")?.disabled).toBe(false);
    await act(async () => root.render(<DmVoidControl level={turning} disabled={false} onAdjust={() => {}} />));
    expect(button("void.lower")?.disabled).toBe(true);
    expect(button("void.lower")?.title).toBe(translate("void.final", "en"));
  });

  it("releases the character to 0 after the DM confirms, also from the stage where the DM takes over, and has no release at 0", async () => {
    const onRelease = vi.fn();
    const release = (): HTMLButtonElement | undefined => [...container.querySelectorAll("button")].find((b) => b.textContent === translate("void.release", "en"));
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(true);
    await act(async () => root.render(<DmVoidControl level={0} disabled={false} onAdjust={() => {}} onRelease={onRelease} />));
    expect(release()).toBeUndefined();
    const turning = stages.findIndex((s) => s.gmTakesOver) + 1;
    await act(async () => root.render(<DmVoidControl level={turning} disabled={false} onAdjust={() => {}} onRelease={onRelease} />));
    expect(button("void.lower")?.disabled).toBe(true);
    expect(release()?.disabled).toBe(false);
    await act(async () => release()?.click());
    expect(confirm).toHaveBeenCalledWith(translate("void.releaseConfirm", "en"));
    expect(onRelease).toHaveBeenCalledTimes(1);
    confirm.mockRestore();
  });

  it("puts the release button left of the steppers, so − and + stay put when it appears, and labels it in words in play", async () => {
    const labels = (): (string | null)[] => [...container.querySelectorAll("button")].map((b) => b.getAttribute("aria-label"));
    const props = { disabled: false, onAdjust: () => {}, onRelease: () => {}, name: "Mira", compact: true };
    await act(async () => root.render(<DmVoidControl level={0} {...props} />));
    const steppers = [translate("play.voidDown", "en", { name: "Mira" }), translate("play.voidUp", "en", { name: "Mira" })];
    expect(labels()).toEqual(steppers);
    await act(async () => root.render(<DmVoidControl level={1} {...props} />));
    expect(labels()).toEqual([translate("void.releaseFor", "en", { name: "Mira" }), ...steppers]);
    expect(container.querySelector("button")?.textContent).toBe(translate("void.releaseShort", "en"));
    await act(async () => root.render(<DmVoidControl level={1} {...props} compact={false} />));
    expect(labels()).toEqual([translate("void.releaseFor", "en", { name: "Mira" }), ...steppers]);
  });

  it("has no release button without onRelease", async () => {
    await act(async () => root.render(<DmVoidControl level={2} disabled={false} onAdjust={() => {}} />));
    expect(container.textContent).not.toContain(translate("void.release", "en"));
  });
});
