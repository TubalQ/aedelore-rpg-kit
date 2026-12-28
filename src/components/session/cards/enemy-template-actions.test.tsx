// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EncounterEnemySchema, type EncounterEnemy } from "@/lib/schemas/session";
import { useLocaleStore } from "@/stores/locale-store";

// Under an enemy in prep: a copy of a campaign template names its template; a
// free enemy and a copy from the bestiary can be saved as a template, and an
// enemy without a name says it needs one.

vi.mock("@/hooks/useEnemySources", () => ({
  useEnemySources: () => ({
    templates: [{ id: 5, data: { name: "Grindvakt" } }],
    bestiary: { creatures: [{ slug: "river-stag", name: "River Stag" }] },
  }),
}));
vi.mock("@/hooks/useStash", () => ({ useCreateStashEntry: () => ({ mutate: vi.fn(), isPending: false }) }));

const { EnemyTemplateActions } = await import("./enemy-template-actions");

let container: HTMLDivElement;
let root: Root;

const enemy = (patch: Record<string, unknown>): EncounterEnemy => EncounterEnemySchema.parse({ name: "Vakt", maxHp: 10, hp: 10, ...patch });

async function render(e: EncounterEnemy, disabled = false): Promise<void> {
  await act(async () =>
    root.render(<EnemyTemplateActions campaignId={1} enemy={e} disabled={disabled} onLinked={() => {}} onDialog={() => {}} />),
  );
}
const saveButton = (): HTMLButtonElement | undefined =>
  Array.from(container.querySelectorAll("button")).find((b) => b.textContent?.includes("Save as template"));

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  useLocaleStore.setState({ locale: "en" });
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});

describe("EnemyTemplateActions", () => {
  it("lets a free enemy with a name be saved as a template", async () => {
    await render(enemy({}));
    expect(saveButton()?.disabled).toBe(false);
    expect(saveButton()?.hasAttribute("aria-describedby")).toBe(false);
    expect(container.textContent).not.toContain("Give the enemy a name");
  });

  it("shows the button disabled, with a visible hint tied to it, for an enemy without a name", async () => {
    await render(enemy({ name: "" }));
    const button = saveButton();
    expect(button?.disabled).toBe(true);
    const hintId = button?.getAttribute("aria-describedby");
    expect(hintId).toBeTruthy();
    const hint = hintId ? document.getElementById(hintId) : null;
    expect(hint?.textContent).toBe("Give the enemy a name to save it as a template.");
  });

  it("names the creature of a bestiary copy and still offers to save it as a template", async () => {
    await render(enemy({ name: "River Stag 2", creature: "river-stag" }));
    expect(container.textContent).toContain("River Stag");
    expect(saveButton()?.disabled).toBe(false);
  });

  it("names the template of a template copy and offers nothing to save", async () => {
    await render(enemy({ name: "Grindvakt 2", templateId: 5 }));
    expect(container.textContent).toContain("Grindvakt");
    expect(saveButton()).toBeUndefined();
  });

  it("offers nothing to save when the session is locked", async () => {
    await render(enemy({}), true);
    expect(saveButton()).toBeUndefined();
  });
});
