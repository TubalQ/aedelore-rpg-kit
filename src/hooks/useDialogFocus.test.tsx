// @vitest-environment jsdom
import { act, useRef, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useDialogFocus } from "./useDialogFocus";

// The dialogs had role="dialog" and Escape, but focus stayed on
// the page behind them, Tab walked out of them, and closing left focus nowhere.

let container: HTMLDivElement;
let root: Root;
let setOpen: (open: boolean) => void = () => {};
const exposeSetOpen = (set: (open: boolean) => void): void => {
  setOpen = set;
};
const onEscape = vi.fn();

function Dialog({ autofocus }: { autofocus: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  useDialogFocus(ref, true, onEscape);
  return (
    <div ref={ref} role="dialog" aria-modal="true">
      <button type="button">first</button>
      <input aria-label="field" data-autofocus={autofocus ? "" : undefined} />
      <button type="button">last</button>
    </div>
  );
}

function Page({ autofocus = false, expose }: { autofocus?: boolean; expose: (set: (open: boolean) => void) => void }) {
  const [open, set] = useState(false);
  expose(set);
  return (
    <>
      <button type="button" onClick={() => set(true)}>opener</button>
      {open && <Dialog autofocus={autofocus} />}
    </>
  );
}

const onInnerEscape = vi.fn();
let setInner: (open: boolean) => void = () => {};
const exposeSetInner = (set: (open: boolean) => void): void => {
  setInner = set;
};

/** A dialog opened from a button inside another open dialog, as a card's chip in a panel. */
function Nested({ expose }: { expose: (set: (open: boolean) => void) => void }) {
  const outer = useRef<HTMLDivElement>(null);
  const inner = useRef<HTMLDivElement>(null);
  const [open, set] = useState(false);
  expose(set);
  useDialogFocus(outer, true, onEscape);
  useDialogFocus(inner, open, onInnerEscape);
  return (
    <div ref={outer} role="dialog" aria-modal="true">
      <button type="button">outer first</button>
      <button type="button">opener</button>
      {open && (
        <div ref={inner} role="dialog" aria-modal="true">
          <button type="button">inner first</button>
          <button type="button">inner last</button>
        </div>
      )}
    </div>
  );
}

const byText = (text: string): HTMLElement => [...container.querySelectorAll<HTMLElement>("button")].find((b) => b.textContent === text)!;
const tab = (shiftKey = false): void => {
  act(() => {
    document.activeElement?.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", shiftKey, bubbles: true, cancelable: true }));
  });
};

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  onEscape.mockReset();
  onInnerEscape.mockReset();
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});

describe("useDialogFocus", () => {
  it("moves focus in, keeps Tab inside, and gives focus back to the opener", async () => {
    await act(async () => root.render(<Page expose={exposeSetOpen} />));
    byText("opener").focus();
    await act(async () => setOpen(true));
    expect(document.activeElement).toBe(byText("first"));

    byText("last").focus();
    tab();
    expect(document.activeElement).toBe(byText("first"));
    tab(true);
    expect(document.activeElement).toBe(byText("last"));

    await act(async () => setOpen(false));
    expect(document.activeElement).toBe(byText("opener"));
  });

  it("starts on the field marked data-autofocus", async () => {
    await act(async () => root.render(<Page autofocus expose={exposeSetOpen} />));
    byText("opener").focus();
    await act(async () => setOpen(true));
    expect(document.activeElement).toBe(container.querySelector("input"));
  });

  it("brings focus back in when it is outside the dialog", async () => {
    await act(async () => root.render(<Page expose={exposeSetOpen} />));
    byText("opener").focus();
    await act(async () => setOpen(true));
    byText("opener").focus();
    tab();
    expect(document.activeElement).toBe(byText("first"));
  });

  it("calls onEscape on Escape", async () => {
    await act(async () => root.render(<Page expose={exposeSetOpen} />));
    await act(async () => setOpen(true));
    act(() => {
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    expect(onEscape).toHaveBeenCalledTimes(1);
  });

  it("leaves Escape and Tab to a dialog opened on top, and takes them back when it closes", async () => {
    await act(async () => root.render(<Nested expose={exposeSetInner} />));
    byText("opener").focus();
    await act(async () => setInner(true));
    expect(document.activeElement).toBe(byText("inner first"));

    // The outer dialog's last element is the inner one's: its trap would send focus to "outer first".
    byText("inner last").focus();
    tab();
    expect(document.activeElement).toBe(byText("inner first"));
    tab(true);
    expect(document.activeElement).toBe(byText("inner last"));

    act(() => {
      byText("inner last").dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    expect(onInnerEscape).toHaveBeenCalledTimes(1);
    expect(onEscape).not.toHaveBeenCalled();

    await act(async () => setInner(false));
    expect(document.activeElement).toBe(byText("opener"));
    act(() => {
      byText("opener").dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    expect(onEscape).toHaveBeenCalledTimes(1);
    byText("opener").focus();
    tab();
    expect(document.activeElement).toBe(byText("outer first"));
  });
});
