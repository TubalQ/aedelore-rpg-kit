// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import { creatures } from "@/lib/schemas/system-data";
import { useLocaleStore } from "@/stores/locale-store";
import { CreatureStats } from "./CreatureStats";

// The stat row a bestiary page shows, from the game data, with its labels in
// the reader's language.

const data = creatures.parse({
  wiki: { book: "bestiary", after: "Threat Level" },
  notes: [],
  swarmSize: 5,
  tiers: [
    { id: "dangerous", labelSv: "Farlig", labelEn: "Dangerous", hp: { min: 30, max: 45 }, armorHp: null, atk: 4, damage: null, dodge: 3, parry: 5, toughness: 3 },
    { id: "extreme", labelSv: "Extrem", labelEn: "Extreme", hp: null, armorHp: null, atk: null, damage: null, dodge: null, parry: null, toughness: null },
  ],
  morales: [{ id: "high", labelSv: "Hög", labelEn: "High" }],
  creatures: [
    {
      slug: "tunnel-worm",
      name: "Tunnel Worm",
      tier: "dangerous",
      swarmTier: "extreme",
      hp: 42,
      armor: { name: "Ringed hide", hp: 6 },
      attacks: [
        { name: "Bite", atk: 4, damage: "2d6+2", range: 1, note: "Drags the target down." },
        { name: "Tail", atk: 4, damage: "2d6", range: null, note: null },
      ],
      reactions: { dodge: 2, parry: 2, toughness: 4, block: null },
      traits: ["Earth Sense"],
      morale: "high",
      victory: null,
    },
    {
      slug: "deep-kraken",
      name: "Deep Kraken",
      tier: "extreme",
      swarmTier: null,
      hp: null,
      armor: null,
      attacks: [],
      reactions: { dodge: 5, parry: 7, toughness: 5, block: 3 },
      traits: [],
      morale: "high",
      victory: "Flee to shallow water.",
    },
  ],
});
const [wurm, kraken] = data.creatures;
/** The stat row's text as the reader sees it (cells joined by a space). */
function render(el: React.ReactElement): string {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  const host = document.createElement("div");
  const root = createRoot(host);
  act(() => root.render(el));
  host.querySelectorAll("dt, dd, li, p").forEach((n) => n.append(" "));
  const out = (host.textContent ?? "").replace(/\s+/g, " ").trim();
  act(() => root.unmount());
  return out;
}

afterEach(() => useLocaleStore.setState({ locale: "en" }));

describe("CreatureStats", () => {
  it("shows tier, swarm tier, HP, armor, reactions, morale, attacks and traits in Swedish", () => {
    useLocaleStore.setState({ locale: "sv" });
    const out = render(<CreatureStats creature={wurm} data={data} locale="sv" />);
    for (const part of [
      "Spelvärden",
      "Hotnivå Farlig",
      "Svärm (5 eller fler) Extrem",
      "HP 42",
      "Rustning Ringed hide (6)",
      "Undvika +2 · Parera +2 · Seghet +4 · Blockera ingen sköld",
      "Moral Hög",
      "Bite +4, 2d6+2, räckvidd 1Drags the target down.",
      "Tail +4, 2d6",
      "Särdrag Earth Sense",
    ]) {
      expect(out).toContain(part);
    }
    expect(out).not.toContain("Seger");
  });

  it("uses the English labels for an English reader", () => {
    useLocaleStore.setState({ locale: "en" });
    const out = render(<CreatureStats creature={wurm} data={data} />);
    expect(out).toContain("Threat tier Dangerous");
    expect(out).toContain("Dodge +2 · Parry +2 · Toughness +4 · Block no shield");
    expect(out).toContain("range 1");
    expect(out).toContain("Swarm (5 or more) Extreme");
  });

  it("names the swarm tier without a number when the system gives no swarm size", () => {
    useLocaleStore.setState({ locale: "sv" });
    const out = render(<CreatureStats creature={wurm} data={{ ...data, swarmSize: null }} locale="sv" />);
    expect(out).toContain("Svärm Extrem");
    expect(out).not.toContain("eller fler");
  });

  it("gives a creature without HP cap its victory condition, and no empty sections", () => {
    useLocaleStore.setState({ locale: "en" });
    const out = render(<CreatureStats creature={kraken} data={data} />);
    expect(out).toContain("HP No HP cap");
    expect(out).toContain("Armor None");
    expect(out).toContain("Block +3");
    expect(out).toContain("Victory Flee to shallow water.");
    expect(out).not.toContain("Attacks");
    expect(out).not.toContain("Traits");
    expect(out).not.toContain("Swarm");
  });
  it("shows the creature's own texts in the reader's language, the Swedish ones where they are given", () => {
    useLocaleStore.setState({ locale: "sv" });
    const sv = {
      ...wurm,
      nameSv: "Grävmask",
      armor: { name: "Ringed hide", nameSv: "Ledad hud", hp: 6 },
      attacks: [{ ...wurm.attacks[0], nameSv: "Bett", noteSv: "Drar ner målet." }, { ...wurm.attacks[1], nameSv: "  " }],
      traitsSv: ["Känner skakningar"],
    };
    const out = render(<CreatureStats creature={sv} data={data} locale="sv" />);
    expect(out).toContain("Rustning Ledad hud (6)");
    expect(out).toContain("Bett +4, 2d6+2, räckvidd 1Drar ner målet.");
    expect(out).toContain("Tail +4, 2d6");
    expect(out).toContain("Särdrag Känner skakningar");
    expect(out).not.toContain("Earth Sense");

    const krakenSv = { ...kraken, nameSv: "Djupkraken", victorySv: "Fly till grunt vatten." };
    expect(render(<CreatureStats creature={krakenSv} data={data} locale="sv" />)).toContain("Seger Fly till grunt vatten.");
    // Without the reader's language the texts stay English.
    expect(render(<CreatureStats creature={krakenSv} data={data} />)).toContain("Flee to shallow water.");
  });

  it("labels the stat row with the shown name", () => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    const host = document.createElement("div");
    const root = createRoot(host);
    act(() => root.render(<CreatureStats creature={{ ...wurm, nameSv: "Grävmask" }} data={data} locale="sv" />));
    expect(host.querySelector("section")?.getAttribute("aria-label")).toBe("Grävmask");
    act(() => root.render(<CreatureStats creature={{ ...wurm, nameSv: "Grävmask" }} data={data} locale="en" />));
    expect(host.querySelector("section")?.getAttribute("aria-label")).toBe("Tunnel Worm");
    act(() => root.unmount());
  });
});
