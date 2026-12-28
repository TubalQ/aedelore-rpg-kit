// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { newEncounter, newEnemy, SessionDataSchema, type EncounterEnemy } from "@/lib/schemas/session";
import { sanitizeDataPatch } from "@/lib/schemas/tolerant";
import { EnemyHp } from "./enemy-hp";

// A session save with a decimal or unsafe HP is refused (HP is a whole
// number), and a refused save blocks every later save of the session. The HP
// inputs send whole numbers, so typing 1.5 cannot block the editor.

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
let host: HTMLDivElement;
const onUpdate = vi.fn<(patch: Partial<EncounterEnemy>, immediate?: boolean) => void>();
const enemy = newEnemy({ name: "Goblin", hp: 5, maxHp: 5 });

beforeEach(() => {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  onUpdate.mockClear();
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

const type = (input: HTMLInputElement, value: string) => {
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
};

/** What the session editor would save for this enemy after the patch. */
const savedWith = (patch: Partial<EncounterEnemy>) =>
  sanitizeDataPatch(SessionDataSchema, { encounters: [{ ...newEncounter(), enemies: [{ ...enemy, ...patch }] }] });

describe("EnemyHp sends whole numbers", () => {
  it.each([
    ["1.5", 1],
    ["-2.7", -2],
    ["", 0],
    ["1e20", Number.MAX_SAFE_INTEGER],
    ["-1e30", Number.MIN_SAFE_INTEGER],
  ])("prep HP %s becomes %d and saves", (raw, hp) => {
    act(() => root.render(<EnemyHp enemy={enemy} mode="prep" disabled={false} onUpdate={onUpdate} />));
    type(host.querySelector<HTMLInputElement>('input[aria-label="HP"]')!, raw);
    expect(onUpdate).toHaveBeenLastCalledWith({ hp });
    expect(savedWith({ hp })).toMatchObject({ ok: true });
  });

  it("prep max HP 7.9 becomes 7 and saves", () => {
    act(() => root.render(<EnemyHp enemy={enemy} mode="prep" disabled={false} onUpdate={onUpdate} />));
    const [, max] = host.querySelectorAll<HTMLInputElement>('input[type="number"]');
    type(max, "7.9");
    expect(onUpdate).toHaveBeenLastCalledWith({ maxHp: 7 });
    expect(savedWith({ maxHp: 7 })).toMatchObject({ ok: true });
  });

  it("play max HP 3.5 becomes 3 and saves", () => {
    act(() => root.render(<EnemyHp enemy={enemy} mode="play" disabled={false} onUpdate={onUpdate} />));
    type(host.querySelector<HTMLInputElement>('input[type="number"]')!, "3.5");
    expect(onUpdate).toHaveBeenLastCalledWith({ maxHp: 3 });
    expect(savedWith({ maxHp: 3 })).toMatchObject({ ok: true });
  });

  it("a decimal HP is still refused by the save, which is why the input truncates", () => {
    expect(savedWith({ hp: 1.5 })).toMatchObject({ ok: false });
  });
});
