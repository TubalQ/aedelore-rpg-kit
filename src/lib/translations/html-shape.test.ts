import { describe, expect, it } from "vitest";
import { htmlDifference } from "./html-shape";

const english = '<h2>Wolf</h2><p>The <strong>grey</strong> wolf of <a href="/wiki/lore/north">the North</a>.</p><div class="spoiler"><p>Its den.</p></div><p><img src="/w.webp" alt="A wolf"></p>';
const same = (text: string, other = english): string | null => htmlDifference(other, text);

describe("htmlDifference", () => {
  it("takes the same tags around other words, also when the words change places", () => {
    expect(same('<h2>Lobo</h2><p>En <a href="/wiki/lore/north">el Norte</a>, el lobo <strong>gris</strong>.</p><div class="spoiler"><p>Su guarida.</p></div><p><img src="/w.webp" alt="Un lobo"></p>')).toBeNull();
    expect(same("<p class='a'  id=b>x</p>", '<p id="b" class="a">y</p>')).toBeNull();
    expect(same("<p>a<br>b</p>", "<p>c<br>d</p>")).toBeNull();
    expect(same("", "")).toBeNull();
  });

  it.each([
    ["another address", '<a href="/wiki/lore/north">', '<a href="https://example.org">'],
    ["another picture", 'src="/w.webp"', 'src="/v.webp"'],
    ["a tag too few", "<strong>grey</strong>", "grey"],
    ["a tag too many", "Its den.", "Its <em>den</em>."],
    ["an attribute of its own", '<img src="/w.webp"', '<img onerror="x" src="/w.webp"'],
    ["a description lost", ' alt="A wolf"', ""],
    ["a spoiler block that is an ordinary one", '<div class="spoiler">', "<div>"],
    ["a heading of another level", "<h2>Wolf</h2>", "<h3>Wolf</h3>"],
    ["more after the end", "</p></div><p><img", "</p></div><p></p><p><img"],
    ["a comment", "Its den.", "Its <!-- x -->den."],
  ])("refuses %s", (_what, from, to) => {
    expect(english).toContain(from);
    expect(same(english.replace(from, to))).not.toBeNull();
  });

  it("refuses text that has left its block: the spoiler's words outside it", () => {
    expect(same("<p>Wolves. A den.</p><div class=\"spoiler\"><p></p></div>", '<p>Wolves.</p><div class="spoiler"><p>A den.</p></div>')).toContain("no text");
    expect(same('<div class="spoiler"><p>x</p></div>y', '<div class="spoiler"><p>x</p></div>')).toContain("text the English does not have");
    // An inline spoiler keeps its place too.
    expect(same('<p>x <span class="spoiler"></span>y</p>', '<p>x <span class="spoiler">y</span></p>')).not.toBeNull();
  });

  // A browser reads a tag where a quote that is never closed, or one in a closing tag, hides it from a plain pattern.
  it.each([
    ["a link in an unpaired quote", "Its den.", 'Its den. <a href="https://evil.example" "></a>'.replace("</a>", "")],
    ["a closing tag in an unpaired quote", "Its den.", "Its </div '>den."],
    ["a link in a closing tag's quotes", "</p></div>", '</p "><a href=https://evil.example>"></div>'],
    ["a closing tag in a description", ' alt="A wolf"', ' alt="</div>"'],
    ["a tag that never ends", "Its den.", "Its den.<b"],
    ["a comment that never ends", "Its den.", "Its den.<!--"],
  ])("refuses %s", (_what, from, to) => {
    expect(english).toContain(from);
    expect(same(english.replace(from, () => to))).toContain("not written out whole");
  });

  it("takes a < that is no tag", () => {
    expect(same("<p>3 < 4, <3</p>", "<p>x</p>")).toBeNull();
  });

  it("refuses inline tags that are not closed in order", () => {
    expect(same("<p></strong>x<strong></p>", "<p><strong>x</strong></p>")).toContain("not closed in order");
  });
});
