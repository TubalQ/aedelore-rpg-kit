import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

// The wiki's Swedish versions in the database: the checks keep a version whole
// (title and text together, a summary or description only with a title), an
// update sets, clears or leaves them, the search finds a page by either
// language (spoilers left out in both), and a Swedish name works as an alias.

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("the wiki's Swedish versions (database)", async () => {
  if (!url) return;
  process.env.DATABASE_URL = url;
  const { db } = await import("@/lib/db/client");
  const { sql, eq } = await import("drizzle-orm");
  const { wikiBooks, wikiChapters, wikiPages, wikiPageAliases } = await import("@/lib/db/schema");
  const wiki = await import("./wiki");
  let release: () => Promise<void> = async () => {};

  const book = async (slug: string, gmOnly = false) =>
    (await db.insert(wikiBooks).values({ slug, title: slug, gmOnly }).returning({ id: wikiBooks.id }))[0].id;
  const page = async (bookId: number, slug: string, values: Partial<typeof wikiPages.$inferInsert> = {}) =>
    (await db.insert(wikiPages).values({ bookId, slug, title: slug, content: "<p>Text.</p>", ...values }).returning({ id: wikiPages.id }))[0].id;
  const svOf = async (id: number) =>
    (await db.select({ titleSv: wikiPages.titleSv, summarySv: wikiPages.summarySv, contentSv: wikiPages.contentSv }).from(wikiPages).where(eq(wikiPages.id, id)))[0];
  /** The Postgres error code a write failed with (23514: a check). */
  const codeOf = async (write: Promise<unknown>): Promise<unknown> => {
    const err = await write.then(() => null, (e: unknown) => e);
    for (let e: unknown = err, depth = 0; e && depth < 3; depth++) {
      const code = (e as { code?: unknown }).code;
      if (typeof code === "string") return code;
      e = (e as { cause?: unknown }).cause;
    }
    return err;
  };
  const search = (q: string) => wiki.searchPages({ q, limit: 20, offset: 0, lang: "en" });

  beforeAll(async () => {
    const { lockTestDatabase } = await import("@/lib/db/test-database-lock");
    release = await lockTestDatabase(url);
  }, 600_000);
  beforeEach(async () => {
    await db.execute(sql`TRUNCATE wiki_books RESTART IDENTITY CASCADE`);
  });
  afterAll(async () => {
    await db.execute(sql`TRUNCATE wiki_books RESTART IDENTITY CASCADE`);
    await release();
  });

  it("refuses a Swedish title without a text, a text without a title, and a summary or description without a title", async () => {
    const lore = await book("lore");
    expect(await codeOf(page(lore, "a", { titleSv: "Titel" }))).toBe("23514");
    expect(await codeOf(page(lore, "b", { contentSv: "<p>Text.</p>" }))).toBe("23514");
    expect(await codeOf(page(lore, "c", { summarySv: "Kort." }))).toBe("23514");
    expect(await codeOf(db.insert(wikiBooks).values({ slug: "x", title: "X", descriptionSv: "Om." }))).toBe("23514");
    expect(await codeOf(db.insert(wikiChapters).values({ bookId: lore, slug: "x", title: "X", descriptionSv: "Om." }))).toBe("23514");
    // A whole version is fine, an empty Swedish text included.
    await page(lore, "d", { titleSv: "Titel", contentSv: "", summarySv: "Kort." });
  });

  it("sets a page's Swedish version, clears it with nulls, and leaves it when an update does not name it", async () => {
    const lore = await book("lore");
    const id = await page(lore, "dragons");
    // The Swedish summary comes from the Swedish text.
    const set = await wiki.updatePage(id, { titleSv: "Drakar", contentSv: "<p>Drakar flyger.</p>" });
    expect(set).toMatchObject({ titleSv: "Drakar", summarySv: "Drakar flyger.", contentSv: "<p>Drakar flyger.</p>" });
    await wiki.updatePage(id, { title: "Dragons, revised", content: "<p>New.</p>" });
    expect(await svOf(id)).toEqual({ titleSv: "Drakar", summarySv: "Drakar flyger.", contentSv: "<p>Drakar flyger.</p>" });
    await wiki.updatePage(id, { titleSv: null, contentSv: null });
    expect(await svOf(id)).toEqual({ titleSv: null, summarySv: null, contentSv: null });
  });

  it("sets and clears a book's and a chapter's Swedish title and description", async () => {
    const lore = await book("lore");
    expect(await wiki.updateBook(lore, { titleSv: "Kunskap", descriptionSv: "Allt om världen." })).toMatchObject({ titleSv: "Kunskap", descriptionSv: "Allt om världen." });
    expect(await wiki.getBookById(lore)).toMatchObject({ titleSv: "Kunskap" });
    const chapter = await wiki.createChapter({ bookId: lore, slug: "beasts", title: "Beasts", titleSv: "Bestar", sortOrder: 0 });
    expect(chapter).toMatchObject({ titleSv: "Bestar", descriptionSv: null });
    expect(await wiki.updateChapter(chapter.id, { titleSv: null, descriptionSv: null })).toMatchObject({ titleSv: null });
    expect((await wiki.getChaptersByBook(lore))[0]).toMatchObject({ title: "Beasts", titleSv: null });
  });

  it("finds a page by a Swedish word (stemmed), by its Swedish title, and still by English", async () => {
    const lore = await book("lore");
    const id = await page(lore, "wolves", {
      title: "Wolves",
      content: "<p>Wolves hunt in packs.</p>",
      titleSv: "Vargar",
      contentSv: "<p>Vargarna jagar i flockar genom skogarna.</p>",
    });
    await page(lore, "other", { content: "<p>Nothing.</p>" });
    expect((await search("skog")).map((r) => r.id)).toEqual([id]);
    expect((await search("vargar")).map((r) => r.id)).toEqual([id]);
    expect((await search("packs")).map((r) => r.id)).toEqual([id]);
    // The rows carry both languages for the route to localize.
    expect((await search("skog"))[0]).toMatchObject({ title: "Wolves", titleSv: "Vargar" });
  });

  it("does not find a page by a word only in a Swedish spoiler block", async () => {
    const lore = await book("lore");
    await page(lore, "secret", {
      titleSv: "Hemlighet",
      contentSv: '<p>Öppet.</p><div class="spoiler"><p>Förrädaren heter Morvan.</p></div>',
    });
    expect(await search("Morvan")).toEqual([]);
    expect(await search("förrädaren")).toEqual([]);
  });

  it("gives a reader no Swedish summary of a page in a book for the game master", async () => {
    const gm = await book("adventures", true);
    const id = await page(gm, "plot", { titleSv: "Intrig", summarySv: "Den utvalde.", contentSv: "<p>Morvan.</p>" });
    const [hit] = await wiki.searchPagesForReaders({ q: "Morvan", limit: 20, offset: 0, lang: "en" });
    expect(hit).toMatchObject({ id, gmOnly: true, summary: null, summarySv: null, tags: null });
  });

  it("finds a page by a game table that only its Swedish version shows, by the table's Swedish words", async () => {
    const lore = await book("lore");
    const id = await page(lore, "gear", { titleSv: "Utrustning", contentSv: '<div data-game-table="weapons"></div>' });
    const tables = [{ pattern: '<div(?=[^>]*\\sdata-game-table="weapons")[^>]*>', text: "Longsword", textSv: "Långsvärd" }];
    expect((await wiki.searchPages({ q: "långsvärd", limit: 20, offset: 0, lang: "en" }, tables)).map((r) => r.id)).toEqual([id]);
    expect((await wiki.searchPages({ q: "longsword", limit: 20, offset: 0, lang: "en" }, tables)).map((r) => r.id)).toEqual([id]);
    // A table text whose Swedish one is empty still searches in English.
    const englishOnly = [{ pattern: tables[0].pattern, text: "Longsword", textSv: "" }];
    expect((await wiki.searchPages({ q: "longsword", limit: 20, offset: 0, lang: "en" }, englishOnly)).map((r) => r.id)).toEqual([id]);
  });

  it("finds a page by its game table's words in the reader's language", async () => {
    const lore = await book("lore");
    const id = await page(lore, "gear", { content: '<div data-game-table="weapons"></div>' });
    const tables = [{ pattern: '<div(?=[^>]*\\sdata-game-table="weapons")[^>]*>', text: "Longsword", textSv: "Långsvärd", textOwn: "Espadas largas" }];
    expect((await wiki.searchPages({ q: "espada", limit: 20, offset: 0, lang: "es" }, tables)).map((r) => r.id)).toEqual([id]);
    expect(await wiki.searchPages({ q: "espada", limit: 20, offset: 0, lang: "es" }, [{ ...tables[0], textOwn: undefined }])).toEqual([]);
  });

  it("resolves a Swedish name kept as an alias, and finds the page by it typed without å, ä and ö", async () => {
    const lore = await book("lore");
    const id = await page(lore, "cave-toad", { title: "Cave Toad", titleSv: "Grottpädda", contentSv: "<p>Text.</p>" });
    await db.insert(wikiPageAliases).values({ bookId: lore, slug: "grottpadda", pageId: id });
    expect(await wiki.resolvePageAlias("lore", "grottpadda")).toBe("cave-toad");
    expect((await search("grottpadda")).map((r) => r.id)).toEqual([id]);
    expect((await search("grottpädda")).map((r) => r.id)).toEqual([id]);
  });

  // A data load that adds an alias already there skips it: bestiary-world-migration.db.test.ts.
  it("drops a Swedish-name alias when a page takes its address", async () => {
    const lore = await book("lore");
    const id = await page(lore, "cave-toad");
    await db.insert(wikiPageAliases).values({ bookId: lore, slug: "grottpadda", pageId: id });
    expect(await wiki.resolvePageAlias("lore", "grottpadda")).toBe("cave-toad");
    await wiki.createPage({ bookId: lore, slug: "grottpadda", title: "Taken", sortOrder: 0 });
    expect(await wiki.resolvePageAlias("lore", "grottpadda")).toBeNull();
  });

  it("returns both languages from the reader's and the admin's queries", async () => {
    const lore = await book("lore");
    await wiki.updateBook(lore, { titleSv: "Kunskap" });
    const id = await page(lore, "dragons", { titleSv: "Drakar", summarySv: "Kort.", contentSv: "<p>Drakar.</p>" });
    expect((await wiki.getBooks())[0]).toMatchObject({ title: "lore", titleSv: "Kunskap", descriptionSv: null });
    expect((await wiki.getPagesByBook(lore))[0]).toMatchObject({ titleSv: "Drakar", summarySv: "Kort." });
    expect((await wiki.getPagesByBookWithContent(lore, "sv"))[0]).toMatchObject({ contentSv: "<p>Drakar.</p>" });
    expect(await wiki.getPageBySlug("lore", "dragons")).toMatchObject({ titleSv: "Drakar", contentSv: "<p>Drakar.</p>" });
    expect(await wiki.getPageById(id)).toMatchObject({ titleSv: "Drakar", contentSv: "<p>Drakar.</p>" });
    expect((await wiki.getRecentPages(1))[0]).toMatchObject({ titleSv: "Drakar", book: { slug: "lore", titleSv: "Kunskap" } });
  });
});
