import { describe, expect, it } from "vitest";
import { legacyWikiPathFromHash, rewriteLegacyWikiLinks, wikiLinkHref } from "./legacy-links";

describe("rewriteLegacyWikiLinks", () => {
  it("points v1 hash links at the v2 page", () => {
    expect(rewriteLegacyWikiLinks('<a href="/wiki#atlas/northwatch">Northwatch</a>')).toBe('<a href="/wiki/atlas/northwatch">Northwatch</a>');
    expect(rewriteLegacyWikiLinks("<a href='/wiki#peoples'>x</a>")).toBe("<a href='/wiki/peoples'>x</a>");
  });

  it("gives a v1 link without the leading slash the same absolute address", () => {
    // Read relative to /wiki/peoples/elves it was /wiki/peoples/wiki, a 404.
    expect(rewriteLegacyWikiLinks('<a href="wiki#peoples/smiths">Smiths</a>')).toBe('<a href="/wiki/peoples/smiths">Smiths</a>');
    expect(rewriteLegacyWikiLinks("<a href='wiki#atlas'>x</a>")).toBe("<a href='/wiki/atlas'>x</a>");
  });

  it("leaves other links alone", () => {
    const html =
      '<a href="/wiki/atlas/northwatch#history">x</a><a href="https://example.com/wiki#a/b">y</a><a href="#top">z</a><a href="../wiki#a/b">w</a><a href="mywiki#a/b">v</a>';
    expect(rewriteLegacyWikiLinks(html)).toBe(html);
  });
});

describe("wikiLinkHref", () => {
  const origin = "https://wiki.example.org";

  it("turns a typed v1 wiki link into the v2 address", () => {
    expect(wikiLinkHref("/wiki#atlas/northwatch", origin)).toBe("/wiki/atlas/northwatch");
    expect(wikiLinkHref(" wiki#peoples/smiths ", origin)).toBe("/wiki/peoples/smiths");
    expect(wikiLinkHref("wiki#peoples", origin)).toBe("/wiki/peoples");
  });

  it("drops this site's origin, also from a v1 link", () => {
    expect(wikiLinkHref("https://wiki.example.org/wiki/atlas/northwatch#history", origin)).toBe("/wiki/atlas/northwatch#history");
    expect(wikiLinkHref("https://wiki.example.org/wiki#atlas/northwatch", origin)).toBe("/wiki/atlas/northwatch");
  });

  it("leaves other addresses as typed", () => {
    for (const url of ["https://example.com/wiki#a/b", "https://wiki.example.org.example.com/x", "#top", "/wiki/atlas", "mailto:a@b.c"]) {
      expect(wikiLinkHref(url, origin)).toBe(url);
    }
  });
});

describe("legacyWikiPathFromHash", () => {
  const books = ["atlas", "peoples"];

  it("sends a v1 address to the v2 page or book", () => {
    expect(legacyWikiPathFromHash("#atlas/northwatch", books)).toBe("/wiki/atlas/northwatch");
    expect(legacyWikiPathFromHash("#peoples", books)).toBe("/wiki/peoples");
    expect(legacyWikiPathFromHash("#Atlas/Northwatch", books)).toBe("/wiki/atlas/northwatch");
  });

  it("sends a page in a book v2 does not have to the search for its name", () => {
    expect(legacyWikiPathFromHash("#sessions/session-2-the-road-to-the-old-mill", books)).toBe("/wiki/search?q=session%202%20the%20road%20to%20the%20old%20mill");
  });

  it("leaves a hash that is no v1 address of a book alone", () => {
    for (const hash of ["", "#", "#top", "#sessions", "#atlas/a/b", "#atlas/", "#the atlas", "#/atlas"]) {
      expect(legacyWikiPathFromHash(hash, books)).toBeNull();
    }
  });
});
