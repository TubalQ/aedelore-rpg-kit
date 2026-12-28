import { describe, expect, it } from "vitest";
import { buildSitemap } from "./sitemap";

const day = (d: number): Date => new Date(Date.UTC(2026, 11, d));
const site = "https://example.org";

describe("buildSitemap", () => {
  const map = buildSitemap(
    site,
    [{ slug: "bestiary", titleSv: "Bestiarium", translations: {} }, { slug: "empty", titleSv: null, translations: {} }],
    [
      { bookSlug: "bestiary", slug: "troll", updatedAt: day(3), titleSv: "Troll", translations: {} },
      { bookSlug: "bestiary", slug: "wolf", updatedAt: day(9), titleSv: null, translations: {} },
    ],
  );

  it("lists every public page once per language it is written in, with the time it changed", () => {
    expect(map.map((e) => [e.url.slice(site.length), e.lastModified])).toEqual([
      ["/sv", undefined],
      ["/", undefined],
      ["/es", undefined],
      ["/sv/wiki", day(9)],
      ["/wiki", day(9)],
      ["/es/wiki", day(9)],
      ["/sv/wiki/bestiary", day(9)],
      ["/wiki/bestiary", day(9)],
      ["/sv/wiki/bestiary/troll", day(3)],
      ["/wiki/bestiary/troll", day(3)],
      ["/wiki/bestiary/wolf", day(9)],
      ["/wiki/empty", undefined],
      ["/sv/privacy", undefined],
      ["/privacy", undefined],
      ["/es/privacy", undefined],
    ]);
  });

  it("names the languages a page is written in on each of its addresses, and no other", () => {
    const languages = { en: `${site}/wiki/bestiary/troll`, sv: `${site}/sv/wiki/bestiary/troll`, "x-default": `${site}/wiki/bestiary/troll` };
    const troll = map.filter((e) => e.url.endsWith("/troll"));
    expect(troll.map((e) => e.alternates)).toEqual([{ languages }, { languages }]);
    expect(map.find((e) => e.url.endsWith("/wolf"))?.alternates).toBeUndefined();
  });

  it("lists a page translated into a further language there, beside the English one", () => {
    const es = { es: { title: "Lobo" } };
    const own = buildSitemap(site, [{ slug: "bestiary", titleSv: null, translations: {} }], [{ bookSlug: "bestiary", slug: "wolf", updatedAt: day(9), titleSv: null, translations: es }]);
    const wolf = own.filter((e) => e.url.endsWith("/wolf"));
    expect(wolf.map((e) => e.url.slice(site.length))).toEqual(["/wiki/bestiary/wolf", "/es/wiki/bestiary/wolf"]);
    expect(Object.keys(wolf[1].alternates?.languages ?? {}).sort()).toEqual(["en", "es", "x-default"]);
    expect(own.some((e) => e.url.endsWith("/es/wiki/bestiary"))).toBe(false);
  });

  it("lists the book page in every language when there is a book to offer, after the landing", () => {
    const own = buildSitemap(site, [], [], { bookPage: true });
    expect(own.map((e) => e.url.slice(site.length)).slice(0, 6)).toEqual(["/sv", "/", "/es", "/sv/book", "/book", "/es/book"]);
    expect(map.some((e) => e.url.includes("/book"))).toBe(false);
  });
});
