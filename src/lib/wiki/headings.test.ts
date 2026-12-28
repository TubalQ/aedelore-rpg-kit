// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { assignHeadingIds, headingSlug } from "./headings";

const parts = (...html: string[]): DocumentFragment[] =>
  html.map((h) => {
    const t = document.createElement("template");
    t.innerHTML = h;
    return t.content;
  });
const ids = (fragments: DocumentFragment[]): (string | null)[] => fragments.flatMap((f) => Array.from(f.querySelectorAll("h2, h3")).map((h) => h.getAttribute("id")));

describe("headingSlug", () => {
  it("keeps the anchors the browser used to make for English and Swedish headings", () => {
    expect(headingSlug("Combat Rules")).toBe("combat-rules");
    expect(headingSlug("Åsa och Örn: väktarna")).toBe("åsa-och-örn-väktarna");
    expect(headingSlug("  Über -- alles  ")).toBe("über-alles");
    expect(headingSlug("Tier 3 (rare)")).toBe("tier-3-rare");
  });

  it("keeps the letters of Spanish and other languages, accents and ñ included", () => {
    expect(headingSlug("Señor Café")).toBe("señor-café");
    expect(headingSlug("¿Qué es la Niñez?")).toBe("qué-es-la-niñez");
    expect(headingSlug("ÉLITE")).toBe("élite");
  });

  it("gives the same anchor for a decomposed letter as for the composed one", () => {
    expect(headingSlug("A\u030Asa")).toBe(headingSlug("Åsa"));
  });

  it("is empty for a heading without a letter or digit", () => {
    expect(headingSlug("⚔️ — ✦")).toBe("");
  });
});

describe("assignHeadingIds", () => {
  it("anchors h2 and h3 and lists them in order, with their level", () => {
    const f = parts("<h2>Overview</h2><h4>Small</h4><h3>Señor Café</h3>");
    expect(assignHeadingIds(f)).toEqual([
      { id: "overview", text: "Overview", level: 2 },
      { id: "señor-café", text: "Señor Café", level: 3 },
    ]);
    expect(f[0].querySelector("h4")?.hasAttribute("id")).toBe(false);
  });

  it("makes repeated headings unique across the parts of a page", () => {
    const f = parts("<h2>Notes</h2><h3>Notes</h3>", "<h2>Notes</h2>");
    assignHeadingIds(f);
    expect(ids(f)).toEqual(["notes", "notes-2", "notes-3"]);
  });

  it("keeps an id the page holds, and an anchor never takes one", () => {
    const f = parts('<h2>Lore</h2><p id="lore">x</p><h2 id="custom">Notes</h2><h2>Custom</h2>');
    expect(assignHeadingIds(f).map((i) => i.id)).toEqual(["lore-2", "custom", "custom-2"]);
  });

  it("numbers a heading without letters by its place, and skips empty headings", () => {
    const f = parts("<h2>One</h2><h2>   </h2><h3>⚔️</h3>");
    expect(assignHeadingIds(f).map((i) => i.id)).toEqual(["one", "section-2"]);
    expect(ids(f)).toEqual(["one", null, "section-2"]);
  });

  it("leaves the headings in a GM spoiler block alone, so the anchors are the same for players and the admin", () => {
    const admin = parts('<h2>Notes</h2><div class="spoiler" data-label="GM Only"><h2>Notes</h2><h3 id="secret">Secret</h3></div><h2>Lore</h2>');
    const player = parts('<h2>Notes</h2><div class="spoiler" data-locked="1"></div><h2>Lore</h2>');
    expect(assignHeadingIds(admin)).toEqual(assignHeadingIds(player));
    expect(ids(admin)).toEqual(["notes", null, "secret", "lore"]);
  });
});
