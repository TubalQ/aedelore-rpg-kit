import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

// The public wiki API in Swedish: English unless `?lang=sv`, each book,
// chapter, page and hit saying in `lang` which language it got, never a *Sv
// key, the same spoiler rule in both languages, and another address (the
// Swedish name) a 308 that keeps `?lang=sv`. An unknown lang is a 400.

vi.mock("@/lib/auth/api-auth", () => ({ apiAuth: async () => null, sessionAuth: async () => null }));

const url = process.env.TEST_DATABASE_URL;

/** Every key of a JSON value, at any depth. */
function keysOf(value: unknown): string[] {
  if (Array.isArray(value)) return value.flatMap(keysOf);
  if (value && typeof value === "object") return Object.entries(value).flatMap(([k, v]) => [k, ...keysOf(v)]);
  return [];
}

describe.skipIf(!url)("the public wiki API in Swedish (database)", async () => {
  if (!url) return;
  process.env.DATABASE_URL = url;
  const { db } = await import("@/lib/db/client");
  const { sql } = await import("drizzle-orm");
  const { wikiBooks, wikiChapters, wikiPages, wikiPageAliases } = await import("@/lib/db/schema");
  const books = await import("./route");
  const book = await import("./books/[slug]/route");
  const byAddress = await import("./books/[slug]/pages/[pageSlug]/route");
  const byId = await import("./pages/[id]/route");
  const search = await import("./search/route");
  let release: () => Promise<void> = async () => {};
  let wolfId = 0;

  beforeAll(async () => {
    const { lockTestDatabase } = await import("@/lib/db/test-database-lock");
    release = await lockTestDatabase(url);
  }, 600_000);
  beforeEach(async () => {
    await db.execute(sql`TRUNCATE wiki_books RESTART IDENTITY CASCADE`);
    const [{ id: bookId }] = await db
      .insert(wikiBooks)
      .values({ slug: "bestiary", title: "Bestiary", description: "Beasts.", titleSv: "Bestiarium", descriptionSv: "Bestar." })
      .returning({ id: wikiBooks.id });
    const [{ id: chapterId }] = await db
      .insert(wikiChapters)
      .values({ bookId, slug: "animals", title: "Animals", titleSv: "Djur" })
      .returning({ id: wikiChapters.id });
    [{ id: wolfId }] = await db
      .insert(wikiPages)
      .values({
        bookId,
        chapterId,
        slug: "wolf",
        title: "Wolf",
        summary: "A wolf.",
        content: '<p>Wolves hunt.</p><div class="spoiler"><p>Secret den.</p></div>',
        titleSv: "Varg",
        summarySv: "En varg.",
        contentSv: '<p>Vargar jagar.</p><div class="spoiler"><p>Hemlig lya.</p></div><div data-game-table="ammunition"></div>',
      })
      .returning({ id: wikiPages.id });
    await db.insert(wikiPageAliases).values({ bookId, slug: "varg", pageId: wolfId });
    await db.insert(wikiPages).values({ bookId, chapterId, slug: "bear", title: "Bear", content: "<p>Bears hunt.</p>", sortOrder: 1 });
  });
  afterAll(async () => {
    await db.execute(sql`TRUNCATE wiki_books RESTART IDENTITY CASCADE`);
    await release();
  });

  const req = (path: string) => new NextRequest(`http://test${path}`);
  const page = (pageSlug: string, query = "") =>
    byAddress.GET(req(`/api/wiki/books/bestiary/pages/${pageSlug}${query}`), { params: Promise.resolve({ slug: "bestiary", pageSlug }) });

  it("gives a page in English without lang, with lang en and no *Sv key", async () => {
    const body = await (await page("wolf")).json();
    expect(body).toMatchObject({ title: "Wolf", summary: "A wolf.", lang: "en" });
    expect(body.content).toContain("Wolves hunt.");
    expect(keysOf(body).filter((k) => /Sv$/.test(k))).toEqual([]);
  });

  it("gives the Swedish version with lang sv, spoilers stripped, and its own tables filled", async () => {
    const body = await (await page("wolf", "?lang=sv")).json();
    expect(body).toMatchObject({ title: "Varg", summary: "En varg.", lang: "sv" });
    expect(body.content).toContain("Vargar jagar.");
    expect(body.content).not.toContain("Hemlig lya");
    // A table only the Swedish version shows is filled from the game data.
    expect(body.content).not.toContain('data-game-table="ammunition"');
    expect(body.content).toContain("<table>");
    expect(keysOf(body).filter((k) => /Sv$/.test(k))).toEqual([]);
  });

  it("gives a page without a Swedish version in English, with lang en, when Swedish is asked for", async () => {
    expect(await (await page("bear", "?lang=sv")).json()).toMatchObject({ title: "Bear", lang: "en" });
  });

  it("answers the Swedish name with a 308 to the page's own address, keeping lang sv", async () => {
    const sv = await page("varg", "?lang=sv");
    expect(sv.status).toBe(308);
    expect(sv.headers.get("location")).toBe("/api/wiki/books/bestiary/pages/wolf?lang=sv");
    const en = await page("varg");
    expect(en.headers.get("location")).toBe("/api/wiki/books/bestiary/pages/wolf");
  });

  it("refuses an unknown language with a 400", async () => {
    expect((await page("wolf", "?lang=de")).status).toBe(400);
    expect((await books.GET(req("/api/wiki?lang=de"), { params: Promise.resolve({}) })).status).toBe(400);
    expect((await search.GET(req("/api/wiki/search?q=wolf&lang=de"), { params: Promise.resolve({}) })).status).toBe(400);
  });

  it("gives the books, a book's tree and a page by id in the language asked for", async () => {
    const en = await (await books.GET(req("/api/wiki"), { params: Promise.resolve({}) })).json();
    expect(en).toEqual([expect.objectContaining({ title: "Bestiary", description: "Beasts.", lang: "en" })]);
    const sv = await (await books.GET(req("/api/wiki?lang=sv"), { params: Promise.resolve({}) })).json();
    expect(sv).toEqual([expect.objectContaining({ title: "Bestiarium", description: "Bestar.", lang: "sv" })]);
    expect(keysOf(sv).filter((k) => /Sv$/.test(k))).toEqual([]);

    const tree = await (await book.GET(req("/api/wiki/books/bestiary?full=1&lang=sv"), { params: Promise.resolve({ slug: "bestiary" }) })).json();
    expect(tree).toMatchObject({ title: "Bestiarium", lang: "sv", chapters: [{ title: "Djur", lang: "sv" }] });
    expect(tree.pages.map((p: { title: string; lang: string }) => [p.title, p.lang])).toEqual([["Varg", "sv"], ["Bear", "en"]]);
    expect(tree.pages[0].content).not.toContain("Hemlig lya");
    expect(keysOf(tree).filter((k) => /Sv$/.test(k))).toEqual([]);
    const treeEn = await (await book.GET(req("/api/wiki/books/bestiary"), { params: Promise.resolve({ slug: "bestiary" }) })).json();
    expect(treeEn).toMatchObject({ title: "Bestiary", lang: "en", chapters: [{ title: "Animals", lang: "en" }] });

    const one = await (await byId.GET(req(`/api/wiki/pages/${wolfId}?lang=sv`), { params: Promise.resolve({ id: String(wolfId) }) })).json();
    expect(one).toMatchObject({ title: "Varg", lang: "sv" });
  });

  it("searches both languages whatever is asked for, and gives the hits in the language asked for", async () => {
    const run = async (query: string) => (await search.GET(req(`/api/wiki/search?${query}`), { params: Promise.resolve({}) })).json();
    expect(await run("q=vargar")).toEqual([expect.objectContaining({ title: "Wolf", lang: "en" })]);
    const sv = await run("q=wolves&lang=sv");
    expect(sv).toEqual([expect.objectContaining({ title: "Varg", summary: "En varg.", lang: "sv" })]);
    expect(keysOf(sv).filter((k) => /Sv$/.test(k))).toEqual([]);
    expect(await run("q=hemlig")).toEqual([]);
  });
});
