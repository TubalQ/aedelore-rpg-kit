// @vitest-environment jsdom
import { act, useRef, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useDialogFocus } from "@/hooks/useDialogFocus";
import type { Visibility } from "@/lib/session/visibility";
import { useLocaleStore } from "@/stores/locale-store";
import { VisibilityPicker } from "./visibility-picker";
import { VisibilityRosterProvider } from "./visibility-roster";

// The chip's dialog inside the plan view's panel on a narrow screen, which is
// a modal with its own useDialogFocus and closes on Escape. Next.js renders
// the React root on `document` itself (next/dist/client/app-index.js), the
// node the hook listens on, so the root here is `document` too: a key handler
// that only stops the event from bubbling cannot keep it from the panel.

const onPanelEscape = vi.fn();

function Panel({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useDialogFocus(ref, true, onPanelEscape);
  return (
    <div ref={ref} role="dialog" aria-modal="true" aria-label="panel">
      <button type="button">panel first</button>
      {children}
      <button type="button">panel last</button>
    </div>
  );
}

let root: Root;
let card: Visibility;

async function render(): Promise<void> {
  await act(async () =>
    root.render(
      <html>
        <body>
          <VisibilityRosterProvider characters={[{ id: 1, name: "Aria" }]}>
            <Panel>
              <VisibilityPicker value={card} disabled={false} onChange={(next) => (card = next)} />
            </Panel>
          </VisibilityRosterProvider>
        </body>
      </html>,
    ),
  );
}

const chip = (): HTMLButtonElement => document.querySelector<HTMLButtonElement>("button[aria-haspopup=dialog]")!;
const picker = (): HTMLElement | null => document.querySelector<HTMLElement>("[role=dialog][aria-label='Who sees it']");
const inPicker = (text: string): HTMLButtonElement =>
  Array.from(picker()!.querySelectorAll<HTMLButtonElement>("button")).find((b) => b.textContent === text || b.getAttribute("aria-label") === text)!;
const key = (init: KeyboardEventInit): void => {
  act(() => {
    document.activeElement?.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init }));
  });
};

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  useLocaleStore.setState({ locale: "en" });
  onPanelEscape.mockReset();
  card = { visibleTo: "all", visibleToRefs: [] };
  root = createRoot(document);
});

afterEach(async () => {
  await act(async () => root.unmount());
});

describe("VisibilityPicker in a panel dialog", () => {
  it("closes on Escape and leaves the panel open", async () => {
    await render();
    chip().focus();
    await act(async () => chip().click());
    expect(picker()).not.toBeNull();
    key({ key: "Escape" });
    expect(picker()).toBeNull();
    expect(onPanelEscape).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(chip());
    // With the picker closed, Escape is the panel's again.
    key({ key: "Escape" });
    expect(onPanelEscape).toHaveBeenCalledTimes(1);
  });

  it("keeps Tab inside the picker while it is open", async () => {
    await render();
    chip().focus();
    await act(async () => chip().click());
    const done = inPicker("Done");
    const close = inPicker("Close");
    done.focus();
    key({ key: "Tab" });
    expect(document.activeElement).toBe(close);
    key({ key: "Tab", shiftKey: true });
    expect(document.activeElement).toBe(done);
  });
});
