import { beforeAll, beforeEach, afterAll, describe, expect, it } from "vitest";

// A page that changes its address keeps the old one as an alias
// (wiki_page_aliases): the old address leads to the page as it is now, never
// through a chain, a live page with the address always wins, and a page or
// book in the trash takes its aliases with it. Search finds a page by an old
// address too. The table keeps an alias in its page's own book.

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("wiki page aliases (database)", async () => {
  if (!url) return;
  process.env.DATABASE_URL = url;
  const { db } = await import("@/lib/db/client");
  const { sql } = await import("drizzle-orm");
  const { wikiBooks, wikiPages, wikiPageAliases } = await import("@/lib/db/schema");
  const { CodedHttpError } = await import("@/lib/api/http-error");
  const wiki = await import("./wiki");
  let release: () => Promise<void> = async () => {};

  const book = async (slug: string) =>
    (await db.insert(wikiBooks).values({ slug, title: slug }).returning({ id: wikiBooks.id }))[0].id;
  const page = async (bookId: number, slug: string, content = "<p>Text.</p>") =>
    (await db.insert(wikiPages).values({ bookId, slug, title: slug, content }).returning({ id: wikiPages.id }))[0].id;
  const postgresCode = (err: unknown): string | undefined => {
    for (let e: unknown = err; e && typeof e === "object"; e = (e as { cause?: unknown }).cause) {
      const code = (e as { code?: unknown }).code;
      if (typeof code === "string") return code;
    }
    return undefined;
  };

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

  it("keeps each old address of a page, leading to where the page is now", async () => {
    const id = await page(await book("lore"), "first");
    await wiki.updatePage(id, { slug: "second" });
    await wiki.updatePage(id, { slug: "third", title: "Third" });

    expect(await wiki.getPageBySlug("lore", "first")).toBeNull();
    expect(await wiki.resolvePageAlias("lore", "first")).toBe("third");
    expect(await wiki.resolvePageAlias("lore", "second")).toBe("third");
    expect(await wiki.resolvePageAlias("lore", "third")).toBeNull();
    expect((await wiki.getPageBySlug("lore", "third"))?.title).toBe("Third");
  });

  it("drops the alias when the page takes its old address back, and keeps the others", async () => {
    const id = await page(await book("lore"), "first");
    await wiki.updatePage(id, { slug: "second" });
    await wiki.updatePage(id, { slug: "first" });

    expect((await wiki.getPageBySlug("lore", "first"))?.id).toBe(id);
    expect(await wiki.resolvePageAlias("lore", "second")).toBe("first");
    const aliases = await db.select({ slug: wikiPageAliases.slug }).from(wikiPageAliases);
    expect(aliases.map((a) => a.slug)).toEqual(["second"]);
  });

  it("refuses an address another live page of the book has, with a code", async () => {
    const lore = await book("lore");
    const id = await page(lore, "first");
    await page(lore, "taken");
    const err = await wiki.updatePage(id, { slug: "taken" }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(CodedHttpError);
    expect(err).toMatchObject({ status: 409, code: "wikiSlugTaken", params: { slug: "taken" } });
    expect((await wiki.getPageBySlug("lore", "first"))?.id).toBe(id);
  });

  it("gives the same code when another page takes the address while the move is under way", async () => {
    const lore = await book("lore");
    const id = await page(lore, "first");
    // Another write holds the address "taken" in an open transaction, so the
    // move's check cannot see it and the unique index stops the move instead.
    let commit: () => void = () => {};
    const gate = new Promise<void>((resolve) => (commit = resolve));
    let inserted: () => void = () => {};
    const holding = new Promise<void>((resolve) => (inserted = resolve));
    const other = db.transaction(async (tx) => {
      await tx.insert(wikiPages).values({ bookId: lore, slug: "taken", title: "Taken", content: "<p>Text.</p>" });
      inserted();
      await gate;
    });
    await holding;
    const move = wiki.updatePage(id, { slug: "taken" }).catch((e: unknown) => e);
    let waiting = false;
    for (let i = 0; i < 100 && !waiting; i++) {
      const [{ n }] = Array.from(
        await db.execute(sql`SELECT count(*)::int AS n FROM pg_locks WHERE locktype = 'transactionid' AND NOT granted`),
      ) as { n: number }[];
      waiting = n > 0;
      if (!waiting) await new Promise((resolve) => setTimeout(resolve, 20));
    }
    commit();
    expect(waiting, "the move waits on the other transaction").toBe(true);
    await other;
    const err = await move;
    expect(err).toBeInstanceOf(CodedHttpError);
    expect(err).toMatchObject({ status: 409, code: "wikiSlugTaken", params: { slug: "taken" } });
    expect((await wiki.getPageBySlug("lore", "first"))?.id).toBe(id);
    expect(await wiki.resolvePageAlias("lore", "first")).toBeNull();
  });

  it("lets a live page with the address win over an alias", async () => {
    const lore = await book("lore");
    const id = await page(lore, "first");
    await wiki.updatePage(id, { slug: "second" });
    const fresh = await page(lore, "first");
    expect((await wiki.getPageBySlug("lore", "first"))?.id).toBe(fresh);
  });

  it("gives nothing for an alias of a page or book in the trash", async () => {
    const lore = await book("lore");
    const id = await page(lore, "first");
    await wiki.updatePage(id, { slug: "second" });
    await wiki.softDeletePage(id);
    expect(await wiki.resolvePageAlias("lore", "first")).toBeNull();

    const other = await book("other");
    const id2 = await page(other, "a");
    await wiki.updatePage(id2, { slug: "b" });
    await wiki.softDeleteBook(other);
    expect(await wiki.resolvePageAlias("other", "a")).toBeNull();
  });

  it("finds a page in search by a name it had before", async () => {
    const id = await page(await book("beasts"), "ember-hound", "<p>A hound of ash.</p>");
    await wiki.updatePage(id, { slug: "ash-hound", title: "Ash Hound" });
    const hits = await wiki.searchPages({ q: "ember hound", limit: 10, offset: 0, lang: "en" });
    expect(hits.map((p) => p.slug)).toEqual(["ash-hound"]);
  });

  it("keeps an alias in its page's book, and an address the wiki takes", async () => {
    const lore = await book("lore");
    const other = await book("other");
    const id = await page(lore, "first");
    const insert = (bookId: number, slug: string) => db.insert(wikiPageAliases).values({ bookId, slug, pageId: id });
    expect(postgresCode(await insert(other, "elsewhere").catch((e: unknown) => e))).toBe("23503");
    expect(postgresCode(await insert(lore, "Not A Slug").catch((e: unknown) => e))).toBe("23514");
    await insert(lore, "fine");
    expect(await wiki.resolvePageAlias("lore", "fine")).toBe("first");
  });
});
