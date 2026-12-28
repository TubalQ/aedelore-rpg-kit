// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { sv } from "@/lib/i18n/sv";
import { en } from "@/lib/i18n/en";
import type { ServedDictionary } from "@/lib/i18n/dictionary-holder";
import { newEnemy, type EncounterEnemy } from "@/lib/schemas/session";
import type { Creature } from "@/lib/schemas/system-data";
import type { SourceLookup } from "@/lib/session/enemy-template";

// "The creature has changed, update?" in the browser, which holds only the
// dictionaries it has loaded. A copy keeps the language it was made
// in, so Update waits for that language's dictionary: without it the labels
// in the copy's notes would come out in the page's language, mixed with the
// creature's own texts in the copy's.

vi.mock("@/lib/i18n/dictionaries", () => ({ BUNDLED_DICTIONARIES: {} }));

let lookup: SourceLookup;
vi.mock("@/hooks/useEnemySources", () => ({ useEnemySources: () => ({ lookup }) }));

const { registerDictionary } = await import("@/lib/i18n/dictionary-holder");
const { RequestLocaleProvider } = await import("@/lib/i18n/locale-context");
const { creatureSource } = await import("@/lib/session/enemy-template");
const { useLocaleStore } = await import("@/stores/locale-store");
const { useToastStore } = await import("@/stores/toast-store");
const { EnemyTemplateUpdates } = await import("./enemy-template-updates");

const served = (locale: "sv" | "en", texts: ServedDictionary["texts"]): ServedDictionary => ({ locale, version: "v1", texts, base: {} });

const data = {
  tiers: [{ id: "dangerous", labelSv: "Farlig", labelEn: "Dangerous", hp: { min: 30, max: 45 }, armorHp: null, atk: 4, damage: null, dodge: 3, parry: 5, toughness: 3 }],
  morales: [{ id: "steady", labelSv: "Stadig", labelEn: "Steady" }],
  swarmSize: 5,
};
const hound: Creature = {
  slug: "ash-hound",
  name: "Ash Hound",
  nameSv: "Askhund",
  tier: "dangerous",
  swarmTier: null,
  hp: 34,
  armor: null,
  attacks: [{ name: "Bite", atk: 4, damage: "1d8+2", range: null, note: null }],
  reactions: { dodge: 3, parry: 2, toughness: 6, block: null },
  traits: [],
  morale: "steady",
  victory: null,
};
/** A copy made before the creature changed: its revision is an older one. */
const copy = (name: string): EncounterEnemy => newEnemy({ name, creature: hound.slug, creatureRev: "older", templateAt: null });

/** fetch's answers, one per call, in the order asked; each waits until the test lets it go. */
const answers: { url: string; answer: (res: Response) => void }[] = [];

let root: Root;
let host: HTMLDivElement;
let updated: EncounterEnemy[] | null;

function render(enemies: EncounterEnemy[]): void {
  act(() =>
    root.render(
      <RequestLocaleProvider locale="en">
        <EnemyTemplateUpdates campaignId={1} enemies={enemies} disabled={false} onChange={(e) => (updated = e)} />
      </RequestLocaleProvider>,
    ),
  );
}
const update = (): HTMLButtonElement => {
  const button = host.querySelector("button");
  if (!button) throw new Error("No update button");
  return button;
};

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  vi.stubGlobal("fetch", (url: string) => new Promise<Response>((answer) => answers.push({ url, answer })));
  // An English page: the browser holds the English dictionary only.
  useLocaleStore.setState({ locale: "en", hydrated: true, chosenHere: false });
  useToastStore.setState({ toasts: [] });
  registerDictionary(served("en", en));
  lookup = {
    template: () => null,
    creature: (slug, count) => (slug === hound.slug ? creatureSource(hound, data, "en", count) : null),
    creaturesAt: "2026-12-20T12:00:00.000Z",
  };
  updated = null;
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  document.body.replaceChildren();
  answers.length = 0;
  vi.unstubAllGlobals();
});

describe("updating copies of a creature in the browser", () => {
  it("updates copies in the page's language at once", () => {
    render([copy("Ash Hound 1")]);
    expect(answers).toEqual([]);
    expect(update().disabled).toBe(false);
    act(() => update().click());
    expect(updated?.[0].notes).toContain(`${en["creature.toughness"]} +6`);
  });

  it("waits for the dictionary of a copy made in another language, and then writes it in that language only", async () => {
    render([copy("Askhund 1"), copy("Ash Hound 2")]);
    expect(answers.map((a) => a.url)).toEqual(["/api/i18n/sv?v=v1"]);
    expect(update().disabled).toBe(true);
    await act(async () => answers[0].answer(Response.json(served("sv", sv))));
    expect(update().disabled).toBe(false);
    act(() => update().click());
    const [swedish, english] = updated ?? [];
    expect(swedish.name).toBe("Askhund 1");
    expect(swedish.notes).toContain(`${sv["creature.toughness"]} +6`);
    expect(swedish.notes).not.toContain(en["creature.toughness"]);
    expect(english.notes).toContain(`${en["creature.toughness"]} +6`);
    expect(useToastStore.getState().toasts).toEqual([]);
  });

  it("shows a dictionary that fails to load and offers no update", async () => {
    // Spanish, which no test here loads: the Swedish one may be held from the test before.
    lookup = {
      ...lookup,
      creature: (slug, count) => (slug === hound.slug ? creatureSource(hound, { ...data, texts: { es: { [hound.name]: "Sabueso" } } }, "en", count) : null),
    };
    render([copy("Sabueso 1")]);
    expect(answers.map((a) => a.url)).toEqual(["/api/i18n/es?v=v1"]);
    await act(async () => answers[0].answer(Response.json({ error: "Internal server error", code: "internalError" }, { status: 500 })));
    expect(update().disabled).toBe(true);
    expect(useToastStore.getState().toasts.map((t) => t.message)).toEqual([en["apiError.internalError"]]);
  });
});
