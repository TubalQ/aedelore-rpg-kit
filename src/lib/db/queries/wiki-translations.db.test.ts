import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { LOCALE_INFO, TRANSLATED_LOCALES } from "@/lib/i18n/locales";
import type { WikiEntry } from "@/lib/translations/file";

// The wiki in a further language (wiki_translations): what the import
// takes and refuses, what the reader's queries and the search give, and that
// nothing the English hides can be found or read in the translation.

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("wiki_translations (database)", async () => {
  if (!url) return;
  process.env.DATABASE_URL = url;
  const { db } = await import("@/lib/db/client");
  const { eq, sql } = await import("drizzle-orm");
  const { wikiBooks, wikiChapters, wikiPages, wikiTranslations } = await import("@/lib/db/schema");
  const { importWikiTranslations, wikiSourceHash } = await import("./wiki-translations");
  const { localizePage } = await import("@/lib/wiki/localize");
  const wiki = await import("./wiki");
  let release: () => Promise<void> = async () => {};
  let book = 0;
  let chapter = 0;
  let wolf = 0;

  const WOLF = '<p>Wolves hunt.</p><div class="spoiler"><p>Their den.</p></div>';
  const LOBO = { title: "Lobo", content: '<p>Los lobos cazan.</p><div class="spoiler"><p>Su guarida.</p></div>', source: wikiSourceHash("Wolf", WOLF) };
  const ANIMALES = { title: "Animales", source: wikiSourceHash("Animals", null) };
  const BESTIARIO = { title: "Bestiario", description: "Bestias.", source: wikiSourceHash("Bestiary", "Beasts.") };
  const run = (entries: Record<string, WikiEntry>) => db.transaction((tx) => importWikiTranslations(tx, "es", entries));
  const search = (q: string, lang: "en" | "sv" | "es" = "es") => wiki.searchPages({ q, limit: 20, offset: 0, lang });
  const count = async () => (await db.select({ id: wikiTranslations.id }).from(wikiTranslations)).length;

  beforeAll(async () => {
    const { lockTestDatabase } = await import("@/lib/db/test-database-lock");
    release = await lockTestDatabase(url);
  }, 600_000);
  beforeEach(async () => {
    await db.execute(sql`TRUNCATE wiki_books RESTART IDENTITY CASCADE`);
    [{ id: book }] = await db.insert(wikiBooks).values({ slug: "bestiary", title: "Bestiary", description: "Beasts." }).returning({ id: wikiBooks.id });
    [{ id: chapter }] = await db.insert(wikiChapters).values({ bookId: book, slug: "animals", title: "Animals" }).returning({ id: wikiChapters.id });
    [{ id: wolf }] = await db.insert(wikiPages).values({ bookId: book, chapterId: chapter, slug: "wolf", title: "Wolf", content: WOLF }).returning({ id: wikiPages.id });
  });
  afterAll(async () => {
    await db.execute(sql`TRUNCATE wiki_books RESTART IDENTITY CASCADE`);
    await release();
  });

  it("imports a book, a chapter and a page, and every reader's query gives them", async () => {
    const done = await run({ bestiary: BESTIARIO, "bestiary/animals": ANIMALES, "bestiary/wolf": LOBO });
    expect(done).toEqual({ added: 3, changed: 0, unchanged: 0, total: 3, missing: [], outdated: [] });
    const page = { title: "Lobo", summary: "Los lobos cazan." };
    expect((await wiki.getBooks())[0].translations).toEqual({ es: { title: "Bestiario", description: "Bestias." } });
    expect((await wiki.getReaderBookBySlug("bestiary"))?.translations).toEqual({ es: { title: "Bestiario", description: "Bestias." } });
    expect((await wiki.getChaptersByBook(book))[0].translations).toEqual({ es: { title: "Animales", description: null } });
    expect((await wiki.getPagesByBook(book))[0].translations).toEqual({ es: page });
    expect((await wiki.getPageBySlug("bestiary", "wolf"))?.translations).toEqual({ es: { ...page, content: LOBO.content } });
    expect((await wiki.getPageById(wolf))?.translations).toEqual({ es: { ...page, content: LOBO.content } });
    expect((await wiki.getRecentPages(1))[0]).toMatchObject({ translations: { es: page }, book: { translations: { es: { title: "Bestiario" } } } });
    expect((await wiki.getSitemapPages())[0].translations).toEqual({ es: { title: "Lobo" } });
    const [full] = await wiki.getPagesByBookWithContent(book, "es");
    expect(full.translations.es).toMatchObject({ content: LOBO.content, updatedAt: expect.any(Number) });
    expect((await wiki.getPagesByBookWithContent(book, "en"))[0].translations).toEqual({});
  });

  it("gives a new time to a text imported again, which the cache of stripped texts goes by", async () => {
    await run({ "bestiary/wolf": LOBO });
    const shownAt = async () => localizePage((await wiki.getPagesByBookWithContent(book, "es"))[0], "es").updatedAt.getTime();
    const first = await shownAt();
    await new Promise((r) => setTimeout(r, 5));
    await run({ "bestiary/wolf": LOBO });
    expect(await shownAt()).toBe(first);
    expect(await run({ "bestiary/wolf": { ...LOBO, title: "El lobo" } })).toMatchObject({ added: 0, changed: 1 });
    expect(await shownAt()).toBeGreaterThan(first);
    expect(await count()).toBe(1);
  });

  it("refuses all of it when one text does not fit the English, and names each", async () => {
    const source = wikiSourceHash("Wolf", "<p>Another text.</p>");
    const bad = async (address: string, entry: WikiEntry): Promise<string> => {
      const done = await run({ "bestiary/animals": ANIMALES, [address]: entry });
      return "problems" in done ? done.problems.join("\n") : "imported";
    };
    expect(await bad("bestiary/bear", { title: "Oso", source })).toContain("bestiary/bear: there is no live");
    expect(await bad("bestiary/wolf", { title: "Lobo", source: LOBO.source })).toContain("has no content");
    expect(await bad("bestiary/wolf", { title: "Lobo", description: "x", source })).toContain("a page takes title and content");
    expect(await bad("bestiary/wolf", { ...LOBO, content: "<p>Su guarida.</p>" })).toContain("the HTML is not the English page's");
    expect(await bad("bestiary/wolf", { ...LOBO, source })).toContain("the English has changed");
    expect(await bad("bestiary", { title: "Bestiario", source: BESTIARIO.source })).toContain("has no description");
    expect(await count()).toBe(0);
    expect(await run({ "bestiary/wolf": LOBO })).toMatchObject({ added: 1 });
  });

  it("does not know a page in the trash, and tells a chapter from a page with the same address", async () => {
    await db.insert(wikiPages).values({ bookId: book, slug: "animals", title: "All animals", content: "<p>All.</p>" });
    const todos = { title: "Todos", content: "<p>Todos.</p>", source: wikiSourceHash("All animals", "<p>All.</p>") };
    expect(await run({ "bestiary/animals": ANIMALES })).toMatchObject({ problems: [expect.stringContaining("write chapter:bestiary/animals or page:bestiary/animals")] });
    // One file holds both, the chapter without a description too, and a thing only once.
    expect(await run({ "bestiary/animals": todos, "page:bestiary/animals": todos })).toMatchObject({ problems: ["page:bestiary/animals: is in the file twice"] });
    expect(await run({ "chapter:bestiary/animals": ANIMALES })).toMatchObject({ added: 1, missing: ["bestiary", "page:bestiary/animals", "bestiary/wolf"] });
    expect(await run({ "chapter:bestiary/animals": ANIMALES, "page:bestiary/animals": todos })).toMatchObject({ added: 1, unchanged: 1 });
    expect((await wiki.getChaptersByBook(book))[0].translations.es?.title).toBe("Animales");
    await wiki.softDeletePage(wolf);
    expect(await run({ "bestiary/wolf": LOBO })).toMatchObject({ problems: [expect.stringContaining("no live")] });
  });

  it("says which texts are missing and which were made from an older English", async () => {
    await run({ "bestiary/wolf": LOBO });
    await wiki.updatePage(wolf, { title: "Grey wolf" });
    expect(await run({ "bestiary/animals": ANIMALES })).toMatchObject({ total: 3, missing: ["bestiary"], outdated: ["bestiary/wolf"] });
    // Still shown: only what the English hides takes a translation away.
    expect(await count()).toBe(1 + 1);
  });

  it("finds a page by its words in the reader's language, with that language's stemmer, and only for its readers", async () => {
    await run({ "bestiary/wolf": LOBO });
    expect((await search("cazando")).map((r) => r.id)).toEqual([wolf]);
    expect((await search("hunting")).map((r) => r.id)).toEqual([wolf]);
    expect(await search("cazando", "en")).toEqual([]);
    expect(await search("cazando", "sv")).toEqual([]);
  });

  it("never finds a page by a word in the translation's spoiler block, nor gives it in the summary", async () => {
    await run({ "bestiary/wolf": LOBO });
    expect(await search("guarida")).toEqual([]);
    expect(JSON.stringify(await search("lobo"))).not.toContain("guarida");
  });

  it("finds no page in the trash by its translation, and finds it again when it is back", async () => {
    await run({ "bestiary/wolf": LOBO });
    await wiki.softDeleteBook(book);
    expect(await search("lobos")).toEqual([]);
    await wiki.restoreBook(book);
    expect((await search("lobos")).map((r) => r.id)).toEqual([wolf]);
  });

  it("gives only the title of a page in a game master's book on the search page", async () => {
    await db.update(wikiBooks).set({ gmOnly: true }).where(eq(wikiBooks.id, book));
    await run({ "bestiary/wolf": LOBO });
    const [hit] = await wiki.searchPagesForReaders({ q: "lobos", limit: 20, offset: 0, lang: "es" });
    expect(hit.translations).toEqual({ es: { title: "Lobo" } });
    expect(localizePage(hit, "es")).toMatchObject({ title: "Lobo", summary: null, tags: null, lang: "es" });
  });

  it("drops a page's translation when the English text hides something else, and only then", async () => {
    await run({ "bestiary/wolf": LOBO });
    await wiki.updatePage(wolf, { content: WOLF.replace("hunt", "hunt at night").replace("<p>Their", "\n<p>Their") });
    expect(await count()).toBe(1);
    await wiki.updatePage(wolf, { content: '<div class="spoiler"><p>Wolves hunt.</p><p>Their den.</p></div>' });
    expect(await count()).toBe(0);
    expect(await search("cazan")).toEqual([]);
  });

  it("does not bring a translation back from a file made before the English hid something", async () => {
    const file = { "bestiary/wolf": LOBO };
    await run(file);
    await wiki.updatePage(wolf, { content: '<p>Wolves.</p><div class="spoiler"><p>They hunt. Their den.</p></div>' });
    expect(await count()).toBe(0);
    expect(await run(file)).toMatchObject({ problems: [expect.stringContaining("the English has changed")] });
    expect(await count()).toBe(0);
    const { parseTranslationsFile } = await import("@/lib/translations/file");
    const { source: _source, ...unsourced } = LOBO;
    expect(parseTranslationsFile(JSON.stringify({ locale: "es", wiki: { "bestiary/wolf": unsourced } }))).toMatchObject({ ok: false, problems: [expect.stringContaining("bestiary/wolf > source: is missing")] });
  });

  it("drops the translation when SQL hides something: a data migration, or a version that does not know the table", async () => {
    await run({ "bestiary/wolf": LOBO });
    const write = (content: string) => db.execute(sql`UPDATE wiki_pages SET content = ${content} WHERE id = ${wolf}`);
    await write(WOLF.replace("hunt", "hunt at night"));
    expect(await count()).toBe(1);
    // A block that is never closed hides the rest of the page.
    await write('<div class="spoiler"><p>Their den.</p><p>Wolves hunt.</p>');
    expect(await count()).toBe(0);
  });

  it.each([
    ["a game table", '<div data-game-table="creature" data-of="lich"></div>'],
    ["a picture", '<p><img src="/map.webp" alt="x"></p>'],
  ])("drops the translation when %s is moved into a spoiler block that has the same words", async (_what, html) => {
    const before = `${html}<div class="spoiler"><p>Its den.</p></div>`;
    await wiki.updatePage(wolf, { content: before });
    await run({ "bestiary/wolf": { title: "Lobo", content: before.replace("Its den", "Su guarida"), source: wikiSourceHash("Wolf", before) } });
    expect(await count()).toBe(1);
    await wiki.updatePage(wolf, { content: `<div class="spoiler"><p>Its den.</p>${html}</div>` });
    expect(await count()).toBe(0);
  });

  it("goes with the page, the chapter and the book when they are deleted for good", async () => {
    await run({ bestiary: BESTIARIO, "bestiary/animals": ANIMALES, "bestiary/wolf": LOBO });
    await wiki.softDeletePage(wolf);
    await wiki.permanentDeletePage(wolf);
    expect(await count()).toBe(2);
    await wiki.softDeleteChapter(chapter);
    await wiki.permanentDeleteChapter(chapter);
    expect(await count()).toBe(1);
    await wiki.softDeleteBook(book);
    await wiki.permanentDeleteBook(book);
    expect(await count()).toBe(0);
  });

  it("takes one row per thing and language, for the one thing its kind names, in a further language only", async () => {
    const row = { kind: "page" as const, pageId: wolf, locale: "es" as const, title: "Lobo", content: "<p>x</p>", sourceHash: "x" };
    await db.insert(wikiTranslations).values(row);
    await expect(db.insert(wikiTranslations).values(row)).rejects.toThrow();
    await expect(db.insert(wikiTranslations).values({ ...row, bookId: book })).rejects.toThrow();
    await expect(db.insert(wikiTranslations).values({ ...row, kind: "book" })).rejects.toThrow();
    await expect(db.insert(wikiTranslations).values({ ...row, pageId: null, bookId: book, kind: "book" })).rejects.toThrow();
    await expect(db.insert(wikiTranslations).values({ ...row, locale: "sv" })).rejects.toThrow();
    expect(await count()).toBe(1);
  });

  it.each(TRANSLATED_LOCALES)("keeps the words in %s with the configuration the search asks with", async (locale) => {
    await db.insert(wikiTranslations).values({ kind: "page", pageId: wolf, locale, title: "Cazando lobos", content: "", sourceHash: "x" });
    const rows = await db.execute(sql`
      SELECT search_vector = setweight(to_tsvector(${LOCALE_INFO[locale].searchConfig}::regconfig, title), 'A') AS same FROM wiki_translations`);
    expect(Array.from(rows)).toEqual([{ same: true }]);
  });
});
