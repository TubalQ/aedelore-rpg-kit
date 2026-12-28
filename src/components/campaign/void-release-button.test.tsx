// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getSystem, setSystem } from "@/systems/runtime";
import { VOID_STAGES } from "@/lib/domain/test-fixtures/void-stages";
import { translate } from "@/lib/i18n";
import { useLocaleStore } from "@/stores/locale-store";
import { VoidReleaseButton } from "./void-release-button";

// The DM's release from the Void. It asks first, and is there from step
// 1 to the last stage (where lowering step by step stops), never at 0. Who
// gets it (only the campaign's DM) is up to its callers, tested there.

let container: HTMLDivElement;
let root: Root;
const original = getSystem();
const LAST = VOID_STAGES.length;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  setSystem({ ...original, voidCorruption: { stages: VOID_STAGES } });
  useLocaleStore.setState({ locale: "sv" });
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  setSystem(original);
  vi.restoreAllMocks();
});

const button = (): HTMLButtonElement | null => container.querySelector("button");

describe("VoidReleaseButton", () => {
  it("is not there at step 0, nor in a system without stages", async () => {
    await act(async () => root.render(<VoidReleaseButton level={0} disabled={false} onRelease={vi.fn()} />));
    expect(button()).toBeNull();
    setSystem({ ...original, voidCorruption: { stages: [] } });
    await act(async () => root.render(<VoidReleaseButton level={2} disabled={false} onRelease={vi.fn()} />));
    expect(button()).toBeNull();
  });

  it("releases only after the DM confirms, at the last stage too", async () => {
    const onRelease = vi.fn();
    const confirm = vi.spyOn(window, "confirm").mockReturnValueOnce(false).mockReturnValueOnce(true);
    await act(async () => root.render(<VoidReleaseButton level={LAST} disabled={false} onRelease={onRelease} />));
    expect(button()?.textContent).toBe(translate("void.release", "sv"));
    await act(async () => button()?.click());
    expect(onRelease).not.toHaveBeenCalled();
    await act(async () => button()?.click());
    expect(onRelease).toHaveBeenCalledTimes(1);
    expect(confirm).toHaveBeenCalledWith(translate("void.releaseConfirm", "sv"));
  });

  it("names the character in its label and question where several are listed, and holds while an action runs", async () => {
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    await act(async () => root.render(<VoidReleaseButton compact name="Mira" level={1} disabled={false} onRelease={vi.fn()} />));
    expect(button()?.getAttribute("aria-label")).toBe(translate("void.releaseFor", "sv", { name: "Mira" }));
    await act(async () => button()?.click());
    expect(confirm).toHaveBeenCalledWith(translate("void.releaseConfirmFor", "sv", { name: "Mira" }));
    await act(async () => root.render(<VoidReleaseButton compact name="Mira" level={1} disabled onRelease={vi.fn()} />));
    expect(button()?.disabled).toBe(true);
  });
});
