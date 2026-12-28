import { describe, expect, it } from "vitest";
import { gameTablePlaceholder } from "./game-tables";
import { WIKI_LABEL_PROSE_MIN, WIKI_SUMMARY_MAX, deriveWikiSummary, stripWikiSpoilers, wikiPlainText } from "./summary.mjs";

// A wiki page's summary is the first sentences of the prose of its first
// section that has any, a long label value counting as prose: no
// spoiler, heading, table, list item, quote, byline or label line, no tag,
// entities decoded, whole sentences up to WIKI_SUMMARY_MAX characters; a page
// without prose has its lines, each ending in punctuation. The database's twin
// of these rules is held equal to them by db/queries/wiki-summary-sql.db.test.ts.

const chars = (s: string | null): number => Array.from(s ?? "").length;

describe("stripWikiSpoilers (public.wiki_strip_spoilers in JavaScript)", () => {
  it("cuts a spoiler block whole, nested elements of the same tag counted", () => {
    expect(stripWikiSpoilers('<p>chapel</p><div class="spoiler"><div><p>cultists</p></div><p>altar</p></div><p>after</p>')).toBe(
      "<p>chapel</p> <p>after</p>",
    );
  });

  it("matches the class without regard to case, in any quotes or none, on any tag", () => {
    expect(stripWikiSpoilers('<p>a</p><DIV CLASS="note Spoiler"><p>x</p></DIV><span class=spoiler>y</span><p>b</p>')).toBe("<p>a</p>  <p>b</p>");
    expect(stripWikiSpoilers("<p>a</p><aside class='x spoiler'>y</aside>")).toBe("<p>a</p> ");
    expect(stripWikiSpoilers('<section class="spoiler"><section>s</section>t</section>u')).toBe(" u");
  });

  it("only takes an element whose class list holds spoiler", () => {
    const html = '<div class="spoiler-box">a</div><div class="spoilers">b</div><div data-class="spoiler">c</div>';
    expect(stripWikiSpoilers(html)).toBe(html);
  });

  it("lets a block that is never closed take the rest of the page", () => {
    expect(stripWikiSpoilers('<p>mountain</p><div class="spoiler"><p>dragon</p><p>hoard</p>')).toBe("<p>mountain</p> ");
    expect(stripWikiSpoilers("")).toBe("");
  });
});

describe("deriveWikiSummary", () => {
  it("never shows a spoiler, a nested one or one never closed", () => {
    expect(deriveWikiSummary('<p>Wolves hunt.</p><div class="spoiler"><p>Secret den.</p></div><p>In packs.</p>')).toBe("Wolves hunt. In packs.");
    expect(
      deriveWikiSummary('<p>Open.</p><div class="spoiler"><div class="spoiler"><p>Inner.</p></div><div><p>Outer.</p></div></div><p>Shown.</p>'),
    ).toBe("Open. Shown.");
    expect(deriveWikiSummary('<div class="spoiler"><p>The traitor is Morvan.</p>')).toBeNull();
    expect(deriveWikiSummary('<p>Shown.</p><div class="spoiler"><p>The traitor is Morvan.</p>')).toBe("Shown.");
  });

  it("leaves the headings out, and a heading starts a section: the prose is the first section's", () => {
    expect(deriveWikiSummary("<h2>A frozen monument</h2><p>Northwatch stands.</p><h3 id=\"x\">Lost <em>glory</em></h3><p>It was more.</p>")).toBe(
      "Northwatch stands.",
    );
    expect(deriveWikiSummary("<h2>A frozen monument</h2><p>No prose here</p><h3>Lost</h3><p>It was more.</p><h3>Later</h3><p>Not this.</p>")).toBe(
      "It was more.",
    );
    expect(deriveWikiSummary("<h1>Title</h1><h2>Only headings</h2>")).toBeNull();
  });

  it("leaves tables and the game data's table placeholders out", () => {
    expect(
      deriveWikiSummary("<table><tbody><tr><th>Name</th><th>Damage</th></tr><tr><td><p>Sword</p></td><td>1d8</td></tr></tbody></table><p>Weapons wear.</p>"),
    ).toBe("Weapons wear.");
    expect(deriveWikiSummary(`<p>Swords cut.</p>${gameTablePlaceholder("weapons", "Swords")}<p>Axes chop.</p>`)).toBe("Swords cut. Axes chop.");
    expect(deriveWikiSummary(`<p>Stages:</p>${gameTablePlaceholder("void-stages")}`)).toBe("Stages:");
    expect(deriveWikiSummary(gameTablePlaceholder("creature", "cave-toad"))).toBeNull();
  });

  it("decodes the entities Tiptap writes, and the named ones the v1 text has", () => {
    expect(deriveWikiSummary("<p>Salt &amp; iron, &lt;b&gt; &quot;quoted&quot; and Ida&#39;s&nbsp;Mill.</p>")).toBe(
      'Salt & iron, <b> "quoted" and Ida\'s Mill.',
    );
    expect(deriveWikiSummary("<p>1&ndash;2 days &hellip; &ouml;st&auml;r &amp;lt;</p>")).toBe("1\u20132 days \u2026 östär &lt;");
    expect(deriveWikiSummary("<p>An &unknown; entity stays.</p>")).toBe("An &unknown; entity stays.");
  });

  it("drops inline tags without a space, and a block end or <br> ends a line", () => {
    expect(deriveWikiSummary('<p><strong>Northwatch</strong>, a <a href="/wiki/x">city</a>.</p><p>It <em>stands</em>.<br>Still.</p>')).toBe(
      "Northwatch, a city. It stands. Still.",
    );
    expect(wikiPlainText('<p>a</p><p>b<br>c</p>x<img src="y">z')).toBe("a b c x z");
    expect(deriveWikiSummary('<p>A picture:</p><p><img src="/uploads/wiki/x.webp" alt="Not text"></p><p>Done.</p>')).toBe("Done.");
    expect(deriveWikiSummary("<p>  lots \n\t of\u00a0 space.  </p>")).toBe("lots of space.");
  });

  it("gives the whole text when it is short enough", () => {
    const text = "x".repeat(WIKI_SUMMARY_MAX - 4) + " no.";
    expect(deriveWikiSummary(`<p>${text}</p>`)).toBe(text);
  });

  it("takes the whole sentences that fit when the text is longer", () => {
    const first = `${"a".repeat(150)}.`;
    const second = `${"b".repeat(100)}?\u201d`;
    const third = `${"c".repeat(100)}!`;
    const out = deriveWikiSummary(`<p>${first} ${second} ${third}</p>`);
    expect(out).toBe(`${first} ${second}`);
    expect(chars(out)).toBeLessThanOrEqual(WIKI_SUMMARY_MAX);
    // A sentence that ends exactly at the limit fits.
    const exact = `${"d".repeat(WIKI_SUMMARY_MAX - 1)}.`;
    expect(deriveWikiSummary(`<p>${exact} More text here.</p>`)).toBe(exact);
    // A full stop inside a number does not end a sentence.
    expect(deriveWikiSummary(`<p>Rule 8.5 says ${"e".repeat(WIKI_SUMMARY_MAX)}.</p>`)).toMatch(/\u2026$/);
  });

  it("cuts a first sentence that is too long at a word, with an ellipsis", () => {
    const words = Array.from({ length: 80 }, (_, i) => `word${i}`).join(" ");
    const out = deriveWikiSummary(`<p>${words}.</p>`);
    expect(out).toMatch(/^word0 word1 .* word\d+\u2026$/);
    expect(chars(out)).toBeLessThanOrEqual(WIKI_SUMMARY_MAX);
    // A comma or a dash at the cut is dropped before the ellipsis.
    const commas = `${"f".repeat(WIKI_SUMMARY_MAX - 10)}, \u2013 ${"g".repeat(50)}`;
    expect(deriveWikiSummary(`<p>${commas}</p>`)).toBe(`${"f".repeat(WIKI_SUMMARY_MAX - 10)}\u2026`);
    // One word longer than the limit is cut inside it.
    const long = deriveWikiSummary(`<p>${"h".repeat(WIKI_SUMMARY_MAX * 2)}</p>`);
    expect(long).toBe(`${"h".repeat(WIKI_SUMMARY_MAX - 1)}\u2026`);
  });

  it("counts characters, not UTF-16 units, as Postgres does", () => {
    const swedish = `${"åäö".repeat(99)}\u{1F409}. Mer text.`;
    const out = deriveWikiSummary(`<p>${swedish}</p>`);
    expect(out).toBe(`${"åäö".repeat(99)}\u{1F409}.`);
    expect(chars(out)).toBe(299);
  });

  it("reads Swedish text with å, ä and ö as any other", () => {
    const html =
      "<h2>En gammal kvarn</h2>\n<p>Kvarnen vid ån, en gång byns stolthet, står kvar som ett minne av böndernas möda och tålamod. " +
      "Den byggdes av ek från skogen öster om sjön och var länge traktens största hus. Hjulet gnisslade dag och natt och mjölet låg som snö på golven.&nbsp;</p>\n" +
      "<h2>Förlorad glans</h2>\n<p>Kvarnen var mer än ett hus.</p>";
    expect(deriveWikiSummary(html)).toBe(
      "Kvarnen vid ån, en gång byns stolthet, står kvar som ett minne av böndernas möda och tålamod. " +
        "Den byggdes av ek från skogen öster om sjön och var länge traktens största hus. " +
        "Hjulet gnisslade dag och natt och mjölet låg som snö på golven.",
    );
    expect(deriveWikiSummary("<p>Vad är det?</p>")).toBe("Vad är det?");
  });

  it("has no summary for no text", () => {
    expect(deriveWikiSummary(null)).toBeNull();
    expect(deriveWikiSummary(undefined)).toBeNull();
    expect(deriveWikiSummary("")).toBeNull();
    expect(deriveWikiSummary("<p></p><p>&nbsp;</p><p><br></p>")).toBeNull();
    expect(wikiPlainText("<p> a </p>")).toBe("a");
  });
});

describe("deriveWikiSummary: prose first", () => {
  it("leaves out a byline without a full stop and the label lines of a bestiary or herbarium page", () => {
    const html =
      "<p><em>Ur bestiariet av kartritaren Ask, Kartritarnas förbund</em></p><hr><p><strong>Klassificering:</strong> Nattväsen<br>" +
      "<strong>Livsmiljö:</strong> Övergivna gruvor<br><strong>Hotnivå:</strong> Måttligt farlig</p><h4>Beskrivning</h4>" +
      "<p>Gruvugglan är en blek fågel med glödande ögon. Den hörs långt innan den syns.</p>";
    expect(deriveWikiSummary(html)).toBe("Gruvugglan är en blek fågel med glödande ögon. Den hörs långt innan den syns.");
    expect(deriveWikiSummary("<p><em>From the bestiary of the mapmaker Ask, Mapmakers' Guild.</em></p><p>It hunts.</p>")).toBe(
      "From the bestiary of the mapmaker Ask, Mapmakers' Guild. It hunts.",
    );
  });

  it("leaves out a religion page's label lines, a label before prose too, in any of its forms", () => {
    const html =
      '<p><strong><a href="/x.webp"><img src="/x.webp" alt="Den tysta stigen"></a></strong></p>' +
      "<p><strong>Namn:&nbsp;</strong>Den tysta stigen&nbsp;<br><strong>Gudom:</strong> Ugglemodern <br><br>" +
      "<strong>Trosföreställningar:</strong> Den tysta stigen följs av nattvakterna. <br></p>" +
      "<p>Ugglemodern ses som en symbol för vaksamhet. <br><br><strong>Läror: </strong><br></p>";
    expect(deriveWikiSummary(html)).toBe("Ugglemodern ses som en symbol för vaksamhet.");
    expect(deriveWikiSummary("<p><strong>Scaling</strong>: For 3 players.</p><p><b><em>Note:</em> </b>Hidden.</p><p>Shown.</p>")).toBe("Shown.");
    // Bold text that is not a label is prose.
    expect(deriveWikiSummary("<p><b>Bold</b> start is prose.</p><p><strong>Note</strong> without a colon.</p>")).toBe(
      "Bold start is prose. Note without a colon.",
    );
  });

  it("leaves out numbered and dashed lines written as paragraphs, list items, quotes and definitions", () => {
    const html =
      "<p>1. Välj folk (ger grundvärden och bonusar)<br>\n2. Välj yrke.<br>\n5. Skriv ner din packning</p>" +
      "<p><strong>Viktigt:</strong> Högst 3 poäng.</p><p>Du väljer fritt bland folken i världen: flodfolk och bergsfolk.</p>" +
      "<p>- Grundvärden<br>- Packning (verktyg, mat med mera).</p><p>* Star.</p><p>3) Third.</p>" +
      "<ul><li><p>In a list.</p></li></ul><blockquote><p>A quote.</p></blockquote><dl><dt>Term.</dt><dd>Definition.</dd></dl>" +
      "<p>Läs tabellen för alla val.</p>";
    expect(deriveWikiSummary(html)).toBe("Du väljer fritt bland folken i världen: flodfolk och bergsfolk. Läs tabellen för alla val.");
  });

  it("does not end a sentence at a number, so a numbered list or a DC is not a cut", () => {
    const html = `<p>Slå 1D20 mot DC 13. ${"a".repeat(100)} färdigheter 5. ${"b".repeat(200)}</p>`;
    const out = deriveWikiSummary(html);
    expect(out).toMatch(/\u2026$/);
    expect(out).toContain("färdigheter 5.");
    expect(deriveWikiSummary(`<p>Roll. Then ${"c".repeat(150)} DC 3. ${"d".repeat(200)}</p>`)).toBe("Roll.");
  });

  it("takes a page with no prose line line by line, each ending in punctuation", () => {
    const magic =
      "<h2>5.1 Mana</h2><p>Siare: Högsta mana 12, mana vid start 6<br>Smed: Högsta mana 4, mana vid start 0</p>" +
      "<ul><li>Övriga: inga</li><li>Se 10.1:</li></ul>";
    expect(deriveWikiSummary(magic)).toBe(
      "Siare: Högsta mana 12, mana vid start 6. Smed: Högsta mana 4, mana vid start 0. Övriga: inga. Se 10.1:",
    );
    const skills =
      "<h2>3.1 Grundvärden</h2><p><strong>Kraft:</strong> Bära, dra och hålla emot<br>" +
      "<strong>Händighet:</strong> Hantverk; finlir<br><strong>Mod:</strong> Din viljas styrka!</p>";
    expect(deriveWikiSummary(skills)).toBe(
      "Kraft: Bära, dra och hålla emot. Händighet: Hantverk; finlir. Mod: Din viljas styrka!",
    );
  });

  it("reads a timeline of boxes: era labels and dates are not prose", () => {
    const html =
      '<div style="max-width:750px"><!-- BEFORE LIGHT --><div><div style="font-weight:bold">DEN TIDIGA ÅLDERN</div>' +
      "<div>Innan floden. Innan bron.</div></div><div><div>Okänt</div><div>Ängarna blommar. Den första lyktan bärs ut.</div></div>" +
      "<div><div>~6,100</div><div>Isen bryter upp.</div></div></div>";
    expect(deriveWikiSummary(html)).toBe("Innan floden. Innan bron. Ängarna blommar. Den första lyktan bärs ut. Isen bryter upp.");
  });

  it("takes a line that ends in an ellipsis or a closing quote as prose", () => {
    expect(deriveWikiSummary("<p>Something trails off&hellip;</p><p>And ends &quot;quoted.&quot;</p><p>Not a sentence</p>")).toBe(
      'Something trails off\u2026 And ends "quoted."',
    );
  });

  it("takes a label's value as prose when it is a long sentence, as a religion page opens", () => {
    const html =
      '<p><strong><a href="/x.webp"><img src="/x.webp" alt="Lyktbärarna"></a></strong></p>' +
      "<p><strong>Namn:</strong> Lyktbärarna<br><strong>Gudom:</strong> Brons väktare<br><br>" +
      "<strong>Tro:</strong>Flodfolket tror att varje bro har sin egen väktare, en stilla kraft som håller samman stränderna och deras gemensamma sånger, och som följer dem genom höstar, översvämningar och varje lång färd från deltat upp till källorna.<br></p>" +
      "<p>Denna väktare anses vara alla flodbors gemensamma röst.</p><h3>Ritualer</h3><p>Lyktorna tänds vid varje fest.</p>";
    expect(deriveWikiSummary(html)).toBe(
      "Flodfolket tror att varje bro har sin egen väktare, en stilla kraft som håller samman stränderna och deras gemensamma sånger, och som följer dem genom höstar, översvämningar och varje lång färd från deltat upp till källorna. " +
        "Denna väktare anses vara alla flodbors gemensamma röst.",
    );
    expect(deriveWikiSummary('<p><strong>Beliefs</strong>: The hill folk believe that every village has a guardian of its own, an old force that holds the village together and follows it through winters, droughts and every long walk from the valleys up to the high pastures.</p>')).toBe(
      "The hill folk believe that every village has a guardian of its own, an old force that holds the village together and follows it through winters, droughts and every long walk from the valleys up to the high pastures.",
    );
  });

  it("leaves a short label value out, a field line with a full stop too", () => {
    const value = `${"v".repeat(WIKI_LABEL_PROSE_MIN - 2)}.`;
    expect(deriveWikiSummary(`<p><strong>Regeneration:</strong> ${value}</p><p>Prose.</p>`)).toBe("Prose.");
    expect(deriveWikiSummary(`<p><strong>Regeneration:</strong> v${value}</p><p>Prose.</p>`)).toBe(`v${value} Prose.`);
    expect(deriveWikiSummary("<p><strong>Hotnivå:</strong> Måttlig.</p><p><strong>Typ:</strong> Giftig svamp</p>")).toBe("Hotnivå: Måttlig. Typ: Giftig svamp.");
  });

  it("does not let the next section's sentences follow a nature page's description", () => {
    const html =
      "<p><em>Studie av fiskaren Edda</em></p><hr><p><strong>Klassificering:</strong> Vattendjur<br><strong>Växtplats:</strong> Sjöar</p>" +
      "<h4>Beskrivning</h4><p>Gäddorna i de stilla sjöarna är tålmodiga jägare. Under isen väntar de orörliga i vassen.</p>" +
      "<h4>Beteende</h4><p>Jagar ensamma i grunda vikar där ljuset är svagt.</p>";
    expect(deriveWikiSummary(html)).toBe("Gäddorna i de stilla sjöarna är tålmodiga jägare. Under isen väntar de orörliga i vassen.");
  });

  it("joins the lines of every section when no section has prose", () => {
    expect(deriveWikiSummary("<p>Intro</p><h2>A</h2><p>Strength: power</p><h2>B</h2><ul><li>one</li></ul>")).toBe(
      "Intro. Strength: power. one.",
    );
  });
});
