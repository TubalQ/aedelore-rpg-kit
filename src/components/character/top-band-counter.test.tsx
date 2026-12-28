// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useLocaleStore } from "@/stores/locale-store";
import { Counter } from "./top-band-counter";

// The purse's coins take a typed amount as well as minus and plus,
// set on Enter or when the field is left, held within 0 and the cap;
// Escape leaves the value as it was.

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  useLocaleStore.setState({ locale: "sv" });
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});

const setValue = (input: HTMLInputElement, value: string) => {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
  setter?.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
};
const key = (input: HTMLInputElement, k: string) => input.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true }));

describe("Counter, typed", () => {
  async function render(onChange: (v: number) => void, value = 4) {
    await act(async () => root.render(<Counter label="Silver" value={value} max={9999} color="red" typed onChange={onChange} />));
    const input = container.querySelector<HTMLInputElement>('input[aria-label="Silver, antal"]');
    if (!input) throw new Error("no input");
    return input;
  }

  it("sets a typed amount on Enter, and holds it to the cap", async () => {
    const onChange = vi.fn();
    const input = await render(onChange);
    await act(async () => {
      input.focus();
      setValue(input, "51");
      key(input, "Enter");
    });
    expect(onChange).toHaveBeenCalledWith(51);
    await act(async () => {
      input.focus();
      setValue(input, "123456");
      input.blur();
    });
    expect(onChange).toHaveBeenLastCalledWith(9999);
  });

  it("leaves the value on Escape, on an empty field and on the same amount", async () => {
    const onChange = vi.fn();
    const input = await render(onChange);
    await act(async () => {
      input.focus();
      setValue(input, "7");
      key(input, "Escape");
    });
    expect(input.value).toBe("4");
    await act(async () => {
      input.focus();
      setValue(input, "");
      input.blur();
    });
    await act(async () => {
      input.focus();
      setValue(input, "4");
      input.blur();
    });
    expect(onChange).not.toHaveBeenCalled();
  });

  it("still steps with minus and plus", async () => {
    const onChange = vi.fn();
    await render(onChange);
    const plus = container.querySelector<HTMLButtonElement>('button[aria-label$="Silver"]:last-of-type');
    await act(async () => plus?.click());
    expect(onChange).toHaveBeenCalledWith(5);
  });

  it("saves nothing for minus at 0", async () => {
    const onChange = vi.fn();
    await render(onChange, 0);
    const minus = container.querySelector<HTMLButtonElement>('button[aria-label$="Silver"]');
    await act(async () => minus?.click());
    expect(onChange).not.toHaveBeenCalled();
  });
});

describe("Counter, typed, with money added meanwhile", () => {
  it("keeps what the DM added while the amount was being typed", async () => {
    const onChange = vi.fn();
    const draw = (value: number) => root.render(<Counter label="Gold" value={value} max={9999} color="red" typed onChange={onChange} />);
    await act(async () => draw(10));
    const input = container.querySelector<HTMLInputElement>('input[aria-label="Gold, antal"]');
    if (!input) throw new Error("no input");
    await act(async () => {
      input.focus();
      setValue(input, "15");
    });
    // The DM gives 20 gold; the live update lands while the player types.
    await act(async () => draw(30));
    expect(input.value).toBe("15");
    await act(async () => key(input, "Enter"));
    expect(onChange).toHaveBeenCalledWith(35);
  });
});
