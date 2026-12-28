// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { newEnemy, type EncounterEnemy } from "@/lib/schemas/session";
import { EnemyList } from "./enemy-list";

// A click in play waited for the 1.5 s autosave pause, so a reload right
// after it warned about unsaved changes (and players saw it late). Buttons and
// choices in play save at once; typing still waits for the pause.

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
let host: HTMLDivElement;
const onChange = vi.fn<(enemies: EncounterEnemy[], immediate?: boolean) => void>();

beforeEach(() => {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  onChange.mockClear();
  act(() => root.render(<EnemyList enemies={[newEnemy({ name: "Goblin", hp: 5, maxHp: 5 })]} mode="play" disabled={false} onChange={onChange} />));
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe("EnemyList in play", () => {
  it("saves an HP button at once", () => {
    act(() => host.querySelector<HTMLButtonElement>('button[aria-label="−1 HP"]')!.click());
    expect(onChange).toHaveBeenCalledTimes(1);
    const [enemies, immediate] = onChange.mock.calls[0];
    expect(enemies[0].hp).toBe(4);
    expect(immediate).toBe(true);
  });

  it("saves a status choice at once", () => {
    const select = [...host.querySelectorAll("select")].find((s) => [...s.options].some((o) => o.value === "fled"))!;
    act(() => {
      select.value = "fled";
      select.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(onChange.mock.calls[0][0][0].status).toBe("fled");
    expect(onChange.mock.calls[0][1]).toBe(true);
  });

  it("lets typing wait for the autosave pause", () => {
    const name = host.querySelector<HTMLInputElement>('input[value="Goblin"]')!;
    act(() => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
      setter.call(name, "Goblin chief");
      name.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(onChange.mock.calls[0][0][0].name).toBe("Goblin chief");
    expect(onChange.mock.calls[0][1]).toBe(false);
  });
});
