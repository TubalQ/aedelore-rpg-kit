import { describe, expect, it } from "vitest";
import { localizeWikiLinks, publicPath, readPublicPath } from "./public-path";

describe("readPublicPath", () => {
  it.each([
    ["/", "en", "/"],
    ["/sv", "sv", "/"],
    ["/wiki/bestiary", "en", "/wiki/bestiary"],
    ["/sv/wiki/bestiary/troll", "sv", "/wiki/bestiary/troll"],
    ["/sv/privacy", "sv", "/privacy"],
    ["/book", "en", "/book"],
    ["/es/book", "es", "/book"],
    ["/es", "es", "/"],
    ["/es/wiki/bestiary/troll", "es", "/wiki/bestiary/troll"],
  ])("reads %s", (pathname, locale, path) => {
    expect(readPublicPath(pathname)).toEqual({ locale, path });
  });

  it.each(["/characters", "/sv/characters", "/sv/sv/wiki", "/sv//evil.example", "/svenska", "/wiki-admin", "/sv/api/wiki", "/sv/", "/es/characters", "/es/sv/wiki", "/sv/es", "/es//evil.example", "/espana", "/es/"])("is not public: %s", (pathname) => {
    expect(readPublicPath(pathname)).toBeNull();
  });
});

describe("publicPath", () => {
  it("gives a language's address of a public page, with its query and hash", () => {
    expect(publicPath("/", "sv")).toBe("/sv");
    expect(publicPath("/wiki/search?q=a#b", "sv")).toBe("/sv/wiki/search?q=a#b");
    expect(publicPath("/wiki#races", "sv")).toBe("/sv/wiki#races");
    expect(publicPath("/", "es")).toBe("/es");
    expect(publicPath("/book", "sv")).toBe("/sv/book");
    expect(publicPath("/wiki/search?q=a#b", "es")).toBe("/es/wiki/search?q=a#b");
  });

  it("leaves English, other pages, anchors and other sites alone", () => {
    expect(publicPath("/wiki", "en")).toBe("/wiki");
    for (const href of ["/login", "#races", "/wiki-admin", "https://example.org/wiki", "/api/book?lang=sv"]) {
      expect(publicPath(href, "sv")).toBe(href);
      expect(publicPath(href, "es")).toBe(href);
    }
  });
});

describe("localizeWikiLinks", () => {
  it("moves the wiki's links only", () => {
    const html = `<a href="/wiki/nature/elk#x">a</a><a href='/wiki'>b</a><a href="/wiki-admin">c</a><img src="/wiki/x">`;
    expect(localizeWikiLinks(html, "sv")).toBe(`<a href="/sv/wiki/nature/elk#x">a</a><a href='/sv/wiki'>b</a><a href="/wiki-admin">c</a><img src="/wiki/x">`);
    expect(localizeWikiLinks(html, "en")).toBe(html);
  });
});
