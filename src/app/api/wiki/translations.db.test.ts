import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

// The public wiki API in a further language (?lang=es): whole versions, the
// spoiler rule, English where there is none, and no key of another language.

vi.mock("@/lib/auth/api-auth", () => ({ apiAuth: async () => null, sessionAuth: async () => null }));

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("the public wiki API in a further language (database)", async () => {
  if (!url) return;
  process.env.DATABASE_URL = url;
  const { db } = await import("@/lib/db/client");
  const { eq, sql } = await import("drizzle-orm");
  const { wikiBooks, wikiPages, wikiPageAliases, wikiTranslations } = await import("@/lib/db/schema");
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
    const [{ id: bookId }] = await db.insert(wikiBooks).values({ slug: "bestiary", title: "Bestiary", titleSv: "Bestiarium" }).returning({ id: wikiBooks.id });
    [{ id: wolfId }] = await db
      .insert(wikiPages)
      .values({ bookId, slug: "wolf", title: "Wolf", content: "<p>Wolves.</p>", titleSv: "Varg", contentSv: "<p>Vargar.</p>" })
      .returning({ id: wikiPages.id });
    await db.insert(wikiPages).values({ bookId, slug: "bear", title: "Bear", content: "<p>Bears.</p>", titleSv: "Björn", contentSv: "<p>Björnar.</p>" });
    await db.insert(wikiPageAliases).values({ bookId, slug: "old-wolf", pageId: wolfId });
    await db.insert(wikiTranslations).values([
      { kind: "book", bookId, locale: "es", title: "Bestiario", sourceHash: "x" },
      { kind: "page", pageId: wolfId, locale: "es", title: "Lobo", summary: "Los lobos.", content: '<p>Los lobos.</p><div class="spoiler"><p>Secreto.</p></div>', sourceHash: "x" },
    ]);
  });
  afterAll(async () => {
    await db.execute(sql`TRUNCATE wiki_books RESTART IDENTITY CASCADE`);
    await release();
  });

  const req = (path: string) => new NextRequest(`http://test${path}`);
  const full = async () => (await book.GET(req("/api/wiki/books/bestiary?full=1&lang=es"), { params: Promise.resolve({ slug: "bestiary" }) })).json();
  const page = (pageSlug: string, query = "") =>
    byAddress.GET(req(`/api/wiki/books/bestiary/pages/${pageSlug}${query}`), { params: Promise.resolve({ slug: "bestiary", pageSlug }) });

  it("gives the version whole on every route, spoilers emptied, and English where there is none", async () => {
    const answers = {
      books: await (await books.GET(req("/api/wiki?lang=es"), undefined as never)).json(),
      full: await full(),
      page: await (await page("wolf", "?lang=es")).json(),
      id: await (await byId.GET(req(`/api/wiki/pages/${wolfId}?lang=es`), { params: Promise.resolve({ id: String(wolfId) }) })).json(),
      search: await (await search.GET(req("/api/wiki/search?q=lobos&lang=es"), undefined as never)).json(),
    };
    expect(answers.books[0]).toMatchObject({ title: "Bestiario", lang: "es" });
    expect(answers.full.pages.map((p: { title: string; lang: string }) => [p.title, p.lang]).sort()).toEqual([["Bear", "en"], ["Lobo", "es"]]);
    expect(answers.page).toMatchObject({ title: "Lobo", summary: "Los lobos.", lang: "es" });
    expect(answers.id).toMatchObject({ title: "Lobo", lang: "es" });
    expect(answers.search).toMatchObject([{ title: "Lobo", summary: "Los lobos.", lang: "es" }]);
    const text = JSON.stringify(answers);
    expect(text).not.toMatch(/Secreto|translations|"\w+Sv"|Varg|Björn/);
  });

  it("changes nothing for English and Swedish", async () => {
    expect(await (await page("wolf")).json()).toMatchObject({ title: "Wolf", lang: "en" });
    expect(await (await page("wolf", "?lang=sv")).json()).toMatchObject({ title: "Varg", lang: "sv" });
    expect(await (await search.GET(req("/api/wiki/search?q=lobos"), undefined as never)).json()).toEqual([]);
  });

  it("gives a book's new translation at once, though the stripped text is kept", async () => {
    const wolf = async () => (await full()).pages.find((p: { slug: string }) => p.slug === "wolf").content;
    expect(await wolf()).toContain("Los lobos.");
    await db.update(wikiTranslations).set({ content: "<p>Otro texto.</p>", updatedAt: new Date(Date.now() + 60_000) }).where(eq(wikiTranslations.pageId, wolfId));
    expect(await wolf()).toContain("Otro texto.");
  });

  it("keeps the language when an old address has moved", async () => {
    expect((await page("old-wolf", "?lang=es")).headers.get("location")).toBe("/api/wiki/books/bestiary/pages/wolf?lang=es");
  });
});
