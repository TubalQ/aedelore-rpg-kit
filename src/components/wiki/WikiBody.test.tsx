// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import { creatures } from "@/lib/schemas/system-data";
import { gameTablePlaceholder } from "@/lib/wiki/game-tables";
import { useLocaleStore } from "@/stores/locale-store";
import { wikiBodyModel } from "@/lib/wiki/body";
import type { Locale } from "@/lib/schemas/preferences";
import { WikiBody } from "./WikiBody";

// A bestiary page's text with its creature's stat row: the row follows the
// paragraph with the anchor of the language the page is written in, and the
// creature's texts are in the reader's language.

const data = creatures.parse({
  wiki: { book: "bestiary", after: "Threat Level", afterSv: "Hotnivå" },
  notes: [],
  tiers: [{ id: "low", labelSv: "Låg", labelEn: "Low", hp: null, armorHp: null, atk: null, damage: null, dodge: null, parry: null, toughness: null }],
  morales: [{ id: "low", labelSv: "Låg", labelEn: "Low" }],
  creatures: [
    {
      slug: "wolf",
      name: "Wolf",
      nameSv: "Varg",
      tier: "low",
      swarmTier: null,
      hp: 8,
      armor: null,
      attacks: [],
      reactions: { dodge: 1, parry: 0, toughness: 0, block: null },
      traits: ["Pack hunter"],
      traitsSv: ["Jagar i flock"],
      morale: "low",
      victory: null,
    },
  ],
});
const wolf = { creature: data.creatures[0], data };
const svPage = "<p>Intro.</p><p><strong>Hotnivå:</strong> Låg</p><h4>Beskrivning</h4>";
const enPage = "<p>Intro.</p><p><strong>Threat Level:</strong> Low</p><h4>Description</h4>";

/** The rendered page as a list of what comes in order: text blocks and stat rows. */
function render(el: React.ReactElement): { order: string[]; text: string } {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  const host = document.createElement("div");
  const root = createRoot(host);
  act(() => root.render(el));
  const order = Array.from(host.querySelectorAll("p, h4, section[data-creature-stats]"))
    .filter((n) => !n.closest("section[data-creature-stats]") || n.matches("section"))
    .map((n) => (n.matches("section") ? `stats:${n.getAttribute("aria-label")}:${n.getAttribute("lang")}` : n.textContent ?? ""));
  const text = host.textContent ?? "";
  act(() => root.unmount());
  return { order, text };
}

/** WikiBody as the page renders it: the model is made on the server from the content. */
function body(
  content: string | null,
  { contentLang = "en", locale = "en", creature = null, creatures = null }: { contentLang?: Locale; locale?: Locale; creature?: typeof wolf | null; creatures?: typeof data | null },
): React.ReactElement {
  const model = wikiBodyModel(content, { contentLang, locale, creature });
  return <WikiBody model={model} locale={locale} creatures={creatures} system={null} />;
}

afterEach(() => useLocaleStore.setState({ locale: "en" }));

describe("WikiBody", () => {
  it("puts the stat row after the Swedish anchor in a Swedish version, with the Swedish texts", () => {
    useLocaleStore.setState({ locale: "sv" });
    const { order, text } = render(body(svPage, { contentLang: "sv", locale: "sv", creature: wolf }));
    expect(order).toEqual(["Intro.", "Hotnivå: Låg", "stats:Varg:sv", "Beskrivning"]);
    expect(text).toContain("Jagar i flock");
  });

  it("looks for the English anchor in an English page, whatever the reader's language, and tags the row with the reader's", () => {
    useLocaleStore.setState({ locale: "sv" });
    const { order, text } = render(body(enPage, { contentLang: "en", locale: "sv", creature: wolf }));
    expect(order).toEqual(["Intro.", "Threat Level: Low", "stats:Varg:sv", "Description"]);
    expect(text).toContain("Jagar i flock");
  });

  it("is English without the new props, and a placeholder row follows the reader's language too", () => {
    expect(render(body(enPage, { creature: wolf })).order).toEqual([
      "Intro.",
      "Threat Level: Low",
      "stats:Wolf:en",
      "Description",
    ]);
    const placeholder = `<p>Kin.</p>${gameTablePlaceholder("creature", "wolf")}`;
    expect(render(body(placeholder, { locale: "sv", creatures: data })).order).toContain("stats:Varg:sv");
  });

  it("anchors the headings of both halves around the stat row as one page", () => {
    const content = "<h2>Notes</h2><p><strong>Threat Level:</strong> Low</p><h2>Notes</h2>";
    const model = wikiBodyModel(content, { contentLang: "en", locale: "en", creature: wolf });
    expect(model.toc.map((t) => t.id)).toEqual(["notes", "notes-2"]);
    const host = document.createElement("div");
    const root = createRoot(host);
    act(() => root.render(<WikiBody model={model} creatures={null} system={null} />));
    expect(Array.from(host.querySelectorAll(".wiki-content h2")).map((h) => h.id)).toEqual(["notes", "notes-2"]);
    expect(host.querySelectorAll("section[data-creature-stats]")).toHaveLength(1);
    act(() => root.unmount());
  });

  it("says a page has no text, under its creature's stat row", () => {
    const { order, text } = render(body(null, { creature: wolf }));
    expect(order).toEqual(["stats:Wolf:en", "This page has no content yet."]);
    expect(text).toContain("Pack hunter");
  });
});
