// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { creatures, creaturesWrite, type CreaturesDefinition } from "@/lib/schemas/system-data";
import { CreaturesEditor } from "./creatures-editor";

// The creatures tab of /system-admin: every creature is checked against the
// bands of its tier, and what falls outside shows as a warning.

const tier = {
  id: "low",
  labelEn: "Low",
  hp: { min: 6, max: 12 },
  armorHp: { min: 0, max: 2 },
  atk: 1,
  damage: { min: "1d4", max: "1d6" },
  dodge: 1,
  parry: 1,
  toughness: 0,
};
const wolf = {
  slug: "wolf",
  name: "Wolf",
  tier: "low",
  swarmTier: null,
  hp: 8,
  armor: null,
  attacks: [{ name: "Bite", atk: 1, damage: "1d6", range: 1, note: null }],
  reactions: { dodge: 1, parry: 1, toughness: 0, block: null },
  traits: [],
  morale: "low",
  victory: null,
};
const value: CreaturesDefinition = creatures.parse({
  wiki: { book: "bestiary", after: "Threat Level" },
  notes: [],
  tiers: [tier],
  morales: [{ id: "low", labelEn: "Low" }],
  creatures: [wolf, { ...wolf, slug: "dire-wolf", name: "Dire Wolf", hp: 30 }],
});

let root: Root;
let host: HTMLDivElement;
const onChange = vi.fn();
const onProblems = vi.fn();

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  onChange.mockReset();
  onProblems.mockReset();
  act(() =>
    root.render(
      <CreaturesEditor value={value} onChange={onChange} onProblems={onProblems} sources={{ attributes: [], weapons: [], bodyparts: [], classes: [] }} />,
    ),
  );
});

afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = "";
});

const typeInto = (input: Element | null, text: string): void => {
  if (!(input instanceof HTMLInputElement) && !(input instanceof HTMLTextAreaElement)) throw new Error("no such input");
  const proto = input instanceof HTMLInputElement ? HTMLInputElement.prototype : HTMLTextAreaElement.prototype;
  act(() => {
    Object.getOwnPropertyDescriptor(proto, "value")?.set?.call(input, text);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
};
const leave = (input: Element | null, to: Element | null = null): void => {
  act(() => {
    input?.dispatchEvent(new FocusEvent("focusout", { bubbles: true, relatedTarget: to }));
  });
};
const lastSaved = (): CreaturesDefinition => onChange.mock.lastCall?.[0] as CreaturesDefinition;

const summaries = (): string[] => Array.from(host.querySelectorAll("details[data-creature] > summary")).map((s) => s.textContent ?? "");

describe("CreaturesEditor", () => {
  it("lists every creature with its tier and counts the ones outside their tier", () => {
    expect(summaries()).toEqual(["WolfLow · HP 8", "Dire WolfLow · HP 301 warning(s)"]);
    expect(host.textContent).toContain("1 with a value outside its tier");
  });

  it("shows the tier's bands and the warning in an opened creature, and saves an edit", () => {
    const dire = host.querySelector<HTMLDetailsElement>('details[data-creature="dire-wolf"]');
    if (!dire) throw new Error("no row for the dire wolf");
    act(() => {
      dire.open = true;
      dire.dispatchEvent(new Event("toggle"));
    });
    expect(dire.textContent).toContain("HP 6-12 · armor HP 0-2 · ATK +1 · damage 1d4-1d6");
    expect(dire.textContent).toContain("Warning: HP 30 is outside Low (6-12).");
    const hp = dire.querySelector<HTMLInputElement>('input[aria-label="HP"]');
    expect(hp).not.toBeNull();
    act(() => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
      setter?.call(hp, "10");
      hp?.dispatchEvent(new Event("input", { bubbles: true }));
    });
    const saved = onChange.mock.lastCall?.[0] as CreaturesDefinition;
    expect(saved.creatures[1].hp).toBe(10);
    expect(onProblems).toHaveBeenLastCalledWith([]);
    expect(dire.textContent).not.toContain("Warning:");
  });

  it("filters to the creatures with a warning", () => {
    const box = host.querySelector<HTMLInputElement>('input[type="checkbox"]');
    act(() => box?.click());
    expect(summaries()).toEqual(["Dire WolfLow · HP 301 warning(s)"]);
  });
});

describe("editing the document", () => {
  const render = (v: unknown) =>
    act(() =>
      root.render(<CreaturesEditor value={v} onChange={onChange} onProblems={onProblems} sources={{ attributes: [], weapons: [], bodyparts: [], classes: [] }} />),
    );
  const button = (text: string) => Array.from(host.querySelectorAll("button")).find((b) => b.textContent === text);

  it("does not call a new creature without a slug a dropped stored one", () => {
    act(() => button("+ Add creature")?.click());
    render(lastSaved());
    expect(lastSaved().creatures).toHaveLength(3);
    expect(host.textContent).not.toContain("are not shown");
    expect(onProblems).toHaveBeenLastCalledWith(["A creature has no slug."]);
  });

  it("says how many stored creatures it cannot show", () => {
    act(() => root.unmount());
    root = createRoot(host);
    render({ ...value, creatures: [...value.creatures, { name: "No slug" }] });
    expect(host.textContent).toContain("1 stored creature(s) have no slug or name and are not shown");
  });

  it("keeps the armor's HP when its name is cleared and typed again", () => {
    const wolfRow = host.querySelector<HTMLDetailsElement>('details[data-creature="wolf"]');
    if (!wolfRow) throw new Error("no row for the wolf");
    act(() => {
      wolfRow.open = true;
      wolfRow.dispatchEvent(new Event("toggle"));
    });
    const armor = () => wolfRow.querySelector('input[aria-label="Armor"]');
    typeInto(armor(), "Hide");
    render(lastSaved());
    typeInto(wolfRow.querySelector('input[aria-label="Armor HP"]'), "2");
    render(lastSaved());
    typeInto(armor(), "");
    render(lastSaved());
    expect(lastSaved().creatures[0].armor).toBeNull();
    expect((wolfRow.querySelector('input[aria-label="Armor HP"]') as HTMLInputElement).value).toBe("2");
    typeInto(armor(), "P");
    expect(lastSaved().creatures[0].armor).toEqual({ name: "P", hp: 2 });
  });

  it("keeps the armor's Swedish name when its name is cleared and typed again", () => {
    const wolfRow = host.querySelector<HTMLDetailsElement>('details[data-creature="wolf"]');
    if (!wolfRow) throw new Error("no row for the wolf");
    act(() => {
      wolfRow.open = true;
      wolfRow.dispatchEvent(new Event("toggle"));
    });
    const armor = () => wolfRow.querySelector('input[aria-label="Armor"]');
    const armorSv = () => wolfRow.querySelector<HTMLInputElement>('input[aria-label="Armor name (Svenska)"]');
    expect(armorSv()?.disabled).toBe(true);
    typeInto(armor(), "Hide");
    render(lastSaved());
    typeInto(armorSv(), "Päls");
    render(lastSaved());
    expect(lastSaved().creatures[0].armor).toEqual({ name: "Hide", nameSv: "Päls", hp: 0 });
    typeInto(armor(), "");
    render(lastSaved());
    expect(lastSaved().creatures[0].armor).toBeNull();
    typeInto(armor(), "Fur");
    expect(lastSaved().creatures[0].armor).toEqual({ name: "Fur", nameSv: "Päls", hp: 0 });
  });

  it("edits the Swedish texts, leaves a blank one out, and saves what the server takes", () => {
    const wolfRow = host.querySelector<HTMLDetailsElement>('details[data-creature="wolf"]');
    if (!wolfRow) throw new Error("no row for the wolf");
    act(() => {
      wolfRow.open = true;
      wolfRow.dispatchEvent(new Event("toggle"));
    });
    const input = (label: string) => wolfRow.querySelector(`[aria-label="${label}"]`);
    typeInto(input("Name (Svenska)"), "Varg");
    render(lastSaved());
    typeInto(input("Bite: name (Svenska)"), "Bett");
    render(lastSaved());
    typeInto(input("Bite: note (Svenska)"), "Biter fast.");
    render(lastSaved());
    typeInto(input("Victory condition (Svenska)"), "Jaga bort flocken.");
    render(lastSaved());
    act(() => Array.from(wolfRow.querySelectorAll("button")).find((b) => b.textContent === "+ Add Swedish trait")?.click());
    render(lastSaved());
    typeInto(input("Swedish trait 1"), "Jagar i flock.");
    render(lastSaved());
    const saved = lastSaved().creatures[0];
    expect(saved).toMatchObject({ nameSv: "Varg", traitsSv: ["Jagar i flock."], victorySv: "Jaga bort flocken." });
    expect(saved.attacks[0]).toMatchObject({ nameSv: "Bett", noteSv: "Biter fast." });
    expect(creaturesWrite.safeParse(JSON.parse(JSON.stringify(lastSaved()))).success).toBe(true);

    typeInto(input("Name (Svenska)"), "  ");
    render(lastSaved());
    act(() => (input("Remove Swedish trait 1") as HTMLButtonElement).click());
    const cleared = JSON.parse(JSON.stringify(lastSaved())) as CreaturesDefinition;
    expect(cleared.creatures[0]).not.toHaveProperty("nameSv");
    expect(cleared.creatures[0]).not.toHaveProperty("traitsSv");
    expect(creaturesWrite.safeParse(cleared).success).toBe(true);
  });

  it("finds a creature by its Swedish name and shows it next to the English one", () => {
    act(() => root.unmount());
    root = createRoot(host);
    render({ ...value, creatures: [{ ...wolf, nameSv: "Varg" }, value.creatures[1]] });
    expect(summaries()[0]).toBe("Wolf / VargLow · HP 8");
    typeInto(host.querySelector('input[aria-label="Search creatures"]'), "varg");
    expect(summaries()).toEqual(["Wolf / VargLow · HP 8"]);
  });

  it("sets the Swedish stat row anchor, and leaves it out when it is blank", () => {
    typeInto(host.querySelector('input[aria-label="Stats after (Svenska)"]'), "Hotnivå");
    expect(lastSaved().wiki).toEqual({ book: "bestiary", after: "Threat Level", afterSv: "Hotnivå" });
    render(lastSaved());
    typeInto(host.querySelector('input[aria-label="Stats after (Svenska)"]'), "");
    expect(JSON.parse(JSON.stringify(lastSaved().wiki))).toEqual({ book: "bestiary", after: "Threat Level" });
  });

  it("takes the creatures along when a tier's ID is renamed", () => {
    typeInto(host.querySelector('input[aria-label="ID"]'), "minor");
    expect(lastSaved().tiers[0].id).toBe("minor");
    expect(lastSaved().creatures.map((c) => c.tier)).toEqual(["minor", "minor"]);
    expect(onProblems).toHaveBeenLastCalledWith([]);
  });
});

describe("the band fields of a tier", () => {
  const field = (name: string) => host.querySelector(`input[aria-label="${name}"]`);

  it("removes the band when both fields are emptied and focus leaves the pair", () => {
    typeInto(field("HP min"), "");
    leave(field("HP min"), field("HP max"));
    typeInto(field("HP max"), "");
    expect(onChange).not.toHaveBeenCalled();
    leave(field("HP max"));
    expect(lastSaved().tiers[0].hp).toBeNull();
    expect((field("HP min") as HTMLInputElement).value).toBe("");
  });

  it("lets min be retyped without max filling it in, and joins the two on leaving", () => {
    typeInto(field("HP min"), "");
    expect((field("HP min") as HTMLInputElement).value).toBe("");
    typeInto(field("HP min"), "8");
    leave(field("HP min"));
    expect(lastSaved().tiers[0].hp).toEqual({ min: 8, max: 12 });
  });

  it("keeps one emptied field empty, says so, and holds saving until the pair is whole", () => {
    typeInto(field("HP max"), "");
    leave(field("HP max"));
    expect(onChange).not.toHaveBeenCalled();
    expect((field("HP max") as HTMLInputElement).value).toBe("");
    expect((field("HP min") as HTMLInputElement).value).toBe("6");
    expect(field("HP max")?.getAttribute("aria-invalid")).toBe("true");
    const problems = (): string[] => onProblems.mock.lastCall?.[0] as string[];
    expect(problems()).toContain("HP: fill in both min and max, or clear both.");

    typeInto(field("HP max"), "14");
    leave(field("HP max"));
    expect(lastSaved().tiers[0].hp).toEqual({ min: 6, max: 14 });
    expect(problems()).not.toContain("HP: fill in both min and max, or clear both.");
    expect(field("HP max")?.getAttribute("aria-invalid")).toBe("false");
  });

  it("removes the band when the other field is emptied too", () => {
    typeInto(field("Damage max"), "");
    leave(field("Damage max"));
    typeInto(field("Damage min"), "");
    leave(field("Damage min"));
    expect(lastSaved().tiers[0].damage).toBeNull();
    expect(onProblems.mock.lastCall?.[0]).not.toContain("Damage: fill in both min and max, or clear both.");
  });
});
