// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BonusesInput } from "./bonuses-input";

// The bonus field of /system-admin: stat and value rows plus free-text notes.
// An entry keeps its text lines until the admin edits its bonuses; then the
// structured form is stored, with every note as written.

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

const stats = ["Strength", "Intelligence", "Stealth"];

function setValue(el: HTMLInputElement | HTMLSelectElement, value: string): void {
  const proto = el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, "value")?.set?.call(el, value);
  el.dispatchEvent(new Event(el instanceof HTMLSelectElement ? "change" : "input", { bubbles: true }));
}

describe("BonusesInput", () => {
  it("shows text lines as rows and notes, and stores the structured form after an edit", () => {
    const onChange = vi.fn();
    act(() => root.render(<BonusesInput value={["+2 Intelligence", "Starting Gold: 10"]} onChange={onChange} stats={stats} />));
    expect(onChange).not.toHaveBeenCalled();
    const amount = host.querySelector<HTMLInputElement>('input[aria-label="Value"]');
    expect(amount?.value).toBe("2");
    expect(host.querySelector<HTMLInputElement>('input[aria-label="Note"]')?.value).toBe("Starting Gold: 10");

    act(() => setValue(amount as HTMLInputElement, "3.6"));
    expect(onChange).toHaveBeenLastCalledWith({ bonuses: [{ stat: "Intelligence", value: 3 }], notes: ["Starting Gold: 10"] });
  });

  it("adds a note and a bonus to the structured form", () => {
    const onChange = vi.fn();
    const value = { bonuses: [{ stat: "Stealth", value: -1 }], notes: [] };
    act(() => root.render(<BonusesInput value={value} onChange={onChange} stats={stats} />));
    const buttons = Array.from(host.querySelectorAll("button"));
    act(() => buttons.find((b) => b.textContent === "+ add note")?.click());
    expect(onChange).toHaveBeenLastCalledWith({ bonuses: [{ stat: "Stealth", value: -1 }], notes: [""] });
    act(() => buttons.find((b) => b.textContent === "+ add bonus")?.click());
    expect(onChange).toHaveBeenLastCalledWith({ bonuses: [{ stat: "Stealth", value: -1 }, { stat: "Strength", value: 1 }], notes: [] });
  });

  it("writes text lines back for a field kept as lines", () => {
    const onChange = vi.fn();
    act(() => root.render(<BonusesInput value={["+2 Strength"]} onChange={onChange} stats={stats} asLines />));
    expect(host.textContent).not.toContain("Notes");
    act(() => setValue(host.querySelector<HTMLSelectElement>('select[aria-label="Stat"]') as HTMLSelectElement, "Stealth"));
    expect(onChange).toHaveBeenLastCalledWith(["+2 Stealth"]);
  });
});
