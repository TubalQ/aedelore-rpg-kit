// @vitest-environment node
import { describe, expect, it } from "vitest";
import { prepareWikiHtml } from "./prepare";
import { sanitizeWikiFragment, sanitizeWikiHtml, serializeWikiFragment } from "./sanitize";
import { stripSpoilerContent } from "./spoilers";

// A page's HTML is made ready on the server: sanitized as before,
// headings anchored, spoiler blocks built, links localized.

describe("prepareWikiHtml", () => {
  it("sanitizes as sanitizeWikiHtml does, through the DOM it works on", () => {
    const html = '<h2 onclick="x()">A</h2><style>p{}</style><div style="position: fixed; top: 0">box</div><p><img src="x" onerror="y()"></p>';
    expect(serializeWikiFragment(sanitizeWikiFragment(html))).toBe(sanitizeWikiHtml(html));
    const [out] = prepareWikiHtml([html], "en").parts;
    expect(out).not.toMatch(/onclick|onerror|<style|fixed/);
  });

  it("anchors the headings in the HTML and returns the sections", () => {
    const { parts, toc } = prepareWikiHtml(["<h2>Combat</h2><p>x</p>", "<h3>Combat</h3>"], "sv");
    expect(parts).toEqual(['<h2 id="combat">Combat</h2><p>x</p>', '<h3 id="combat-2">Combat</h3>']);
    expect(toc.map((t) => t.id)).toEqual(["combat", "combat-2"]);
  });

  it("puts v1 wiki links in the v2 form, in the reader's language", () => {
    const [out] = prepareWikiHtml(['<p><a href="/wiki#rules/combat">c</a></p>'], "sv").parts;
    expect(out).toContain('href="/sv/wiki/rules/combat"');
  });

  it("builds a GM spoiler block as a <details> that opens without JavaScript", () => {
    const [out] = prepareWikiHtml(['<div class="spoiler" data-label="GM Only"><h2>Plot</h2><p>Secret.</p></div>'], "en").parts;
    expect(out).toBe(
      '<details class="spoiler" data-label="GM Only"><summary class="spoiler-header"><span><span class="spoiler-icon" aria-hidden="true"></span> GM Only</span></summary><div class="spoiler-body"><h2>Plot</h2><p>Secret.</p></div></details>',
    );
  });

  it("shows a player the emptied block as the closed placeholder, without its text", () => {
    const [out] = prepareWikiHtml([stripSpoilerContent('<div class="spoiler" data-label="GM Only"><p>Secret.</p></div>')], "en").parts;
    expect(out).toBe('<div class="spoiler collapsed" data-label="GM Only" data-locked="1"><div class="spoiler-header">\u{1F512} GM Only</div></div>');
  });

  it("labels a spoiler block without a label as Spoiler", () => {
    const [out] = prepareWikiHtml(['<div class="spoiler"><p>x</p></div>'], "en").parts;
    expect(out).toContain("</span> Spoiler</span></summary>");
  });

  // The browser parses the HTML again: it must build the tree that was
  // cleaned, or what DOMPurify let through is not what the page gets.
  describe("gives HTML that parses back to itself", () => {
    const reparsed = (html: string): string => {
      // The server's DOM, an HTML document as the browser's is.
      const box = sanitizeWikiFragment("").ownerDocument.createElement("div");
      box.innerHTML = html;
      return box.innerHTML;
    };
    const cases = [
      '<h2>A</h2><div class="spoiler" data-label="GM"><h3>B</h3><p>x</p><div class="spoiler"><p>y</p></div></div>',
      '<table><tbody><tr><td><div class="spoiler"><p>in a cell</p></div></td></tr></tbody></table>',
      '<svg><g class="spoiler"><title>x</title><text>hi</text></g></svg>',
      '<math><mi class="spoiler">x</mi></math>',
      '<svg><foreignObject><div class="spoiler"><p>x</p></div></foreignObject></svg>',
      '<table><tbody><tr class="spoiler"><td>gm secret</td></tr></tbody></table>',
      '<ul><li class="spoiler">x</li></ul>',
      '<p><span class="spoiler">x</span></p>',
    ];
    for (const html of cases) {
      it(html, () => {
        for (const input of [html, stripSpoilerContent(html)]) {
          const [out] = prepareWikiHtml([input], "en").parts;
          expect(reparsed(out)).toBe(out);
        }
      });
    }

    it("builds only a block of the HTML that can hold text, outside SVG and MathML", () => {
      const [svg, row, cell] = prepareWikiHtml([cases[2], cases[5], cases[1]], "en").parts;
      expect(svg).not.toContain("<details");
      expect(row).not.toContain("<details");
      expect(cell).toContain('<details class="spoiler">');
    });
  });
});
