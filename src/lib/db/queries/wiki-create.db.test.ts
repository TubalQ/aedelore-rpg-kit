import { beforeAll, beforeEach, afterAll, describe, expect, it } from "vitest";

// A new page, alone or in a bulk import, gets the code wikiSlugTaken for an
// address a live page of the book has, also when the unique index stops a
// page created at the same moment. A new page with an alias's address takes
// the address over, and the alias goes in the same transaction, as when a
// page moves there. Nothing else changes: other aliases, other books.

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("new wiki pages and taken addresses (database)", async () => {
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
  const page = async (bookId: number, slug: string) =>
    (await db.insert(wikiPages).values({ bookId, slug, title: slug, content: "<p>Text.</p>" }).returning({ id: wikiPages.id }))[0].id;
  const aliases = async () =>
    (await db.select({ bookId: wikiPageAliases.bookId, slug: wikiPageAliases.slug, pageId: wikiPageAliases.pageId }).from(wikiPageAliases))
      .sort((a, b) => a.bookId - b.bookId || a.slug.localeCompare(b.slug));
  const liveSlugs = async (bookId: number) =>
    (await db.select({ slug: wikiPages.slug }).from(wikiPages).where(sql`book_id = ${bookId}`)).map((r) => r.slug).sort();

  /**
   * Runs `write` while another transaction holds a new page at `slug`, so
   * that the write's check cannot see it and the unique index stops it.
   */
  const whileHeld = async (bookId: number, slug: string, write: () => Promise<unknown>): Promise<unknown> => {
    let commit: () => void = () => {};
    const gate = new Promise<void>((resolve) => (commit = resolve));
    let inserted: () => void = () => {};
    const holding = new Promise<void>((resolve) => (inserted = resolve));
    const other = db.transaction(async (tx) => {
      await tx.insert(wikiPages).values({ bookId, slug, title: "Held", content: "<p>Text.</p>" });
      inserted();
      await gate;
    });
    await holding;
    const result = write().catch((e: unknown) => e);
    let waiting = false;
    for (let i = 0; i < 100 && !waiting; i++) {
      const [{ n }] = Array.from(
        await db.execute(sql`SELECT count(*)::int AS n FROM pg_locks WHERE locktype = 'transactionid' AND NOT granted`),
      ) as { n: number }[];
      waiting = n > 0;
      if (!waiting) await new Promise((resolve) => setTimeout(resolve, 20));
    }
    commit();
    expect(waiting, "the write waits on the other transaction").toBe(true);
    await other;
    return result;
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

  it("refuses a new page at an address a live page of the book has, with a code", async () => {
    const lore = await book("lore");
    await page(lore, "taken");
    const err = await wiki.createPage({ bookId: lore, slug: "taken", title: "Again", sortOrder: 0 }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(CodedHttpError);
    expect(err).toMatchObject({ status: 409, code: "wikiSlugTaken", params: { slug: "taken" } });
    expect(await liveSlugs(lore)).toEqual(["taken"]);
  });

  it("gives the same code when another page takes the address while the page is created", async () => {
    const lore = await book("lore");
    const err = await whileHeld(lore, "taken", () =>
      wiki.createPage({ bookId: lore, slug: "taken", title: "Again", sortOrder: 0 }),
    );
    expect(err).toBeInstanceOf(CodedHttpError);
    expect(err).toMatchObject({ status: 409, code: "wikiSlugTaken", params: { slug: "taken" } });
    expect(await liveSlugs(lore)).toEqual(["taken"]);
  });

  it("refuses a bulk import with a taken address, with the same code as a single page", async () => {
    const lore = await book("lore");
    await page(lore, "griffin");
    const err = await wiki
      .bulkImportPages(lore, null, [
        { title: "G", slug: "griffin", sortOrder: 0 },
        { title: "H", slug: "hydra", sortOrder: 0 },
      ])
      .catch((e: unknown) => e);
    expect(err).toBeInstanceOf(CodedHttpError);
    expect(err).toMatchObject({ status: 409, code: "wikiSlugTaken", params: { slug: "griffin" } });
    expect(await liveSlugs(lore)).toEqual(["griffin"]);
  });

  it("names every taken address when the import has several", async () => {
    const lore = await book("lore");
    await page(lore, "griffin");
    await page(lore, "hydra");
    const err = await wiki
      .bulkImportPages(lore, null, [
        { title: "G", slug: "griffin", sortOrder: 0 },
        { title: "H", slug: "hydra", sortOrder: 0 },
        { title: "S", slug: "sphinx", sortOrder: 0 },
      ])
      .catch((e: unknown) => e);
    expect(err).toMatchObject({ status: 409, code: "wikiSlugsTaken" });
    expect((err as { params: { slugs: string } }).params.slugs.split(", ").sort()).toEqual(["griffin", "hydra"]);
    expect(await liveSlugs(lore)).toEqual(["griffin", "hydra"]);
  });

  it("says when the import itself has an address twice, which the book does not have", async () => {
    const lore = await book("lore");
    const err = await wiki
      .bulkImportPages(lore, null, [
        { title: "H", slug: "hydra", sortOrder: 0 },
        { title: "H2", slug: "hydra", sortOrder: 0 },
      ])
      .catch((e: unknown) => e);
    expect(err).toMatchObject({ status: 409, code: "wikiImportSlugTwice", params: { slugs: "hydra" } });
    expect(await liveSlugs(lore)).toEqual([]);
  });

  it("gives the same code when another page takes an address while the import runs", async () => {
    const lore = await book("lore");
    const err = await whileHeld(lore, "hydra", () =>
      wiki.bulkImportPages(lore, null, [
        { title: "G", slug: "griffin", sortOrder: 0 },
        { title: "H", slug: "hydra", sortOrder: 0 },
      ]),
    );
    expect(err).toBeInstanceOf(CodedHttpError);
    expect(err).toMatchObject({ status: 409, code: "wikiSlugTaken", params: { slug: "hydra" } });
    expect(await liveSlugs(lore)).toEqual(["hydra"]);
  });

  it("lets a new page take an alias's address, and drops only that alias", async () => {
    const lore = await book("lore");
    const other = await book("other");
    const moved = await page(lore, "first");
    await wiki.updatePage(moved, { slug: "second" });
    await wiki.updatePage(moved, { slug: "third" });
    const elsewhere = await page(other, "first");
    await wiki.updatePage(elsewhere, { slug: "moved" });

    const fresh = await wiki.createPage({ bookId: lore, slug: "first", title: "Fresh", sortOrder: 0 });

    expect((await wiki.getPageBySlug("lore", "first"))?.id).toBe(fresh.id);
    expect(await aliases()).toEqual([
      { bookId: lore, slug: "second", pageId: moved },
      { bookId: other, slug: "first", pageId: elsewhere },
    ]);
    expect(await wiki.resolvePageAlias("lore", "second")).toBe("third");
    expect(await wiki.resolvePageAlias("other", "first")).toBe("moved");
    expect((await wiki.getPageBySlug("lore", "third"))?.id).toBe(moved);
  });

  it("lets a bulk import take aliases' addresses, and drops only those aliases", async () => {
    const lore = await book("lore");
    const other = await book("other");
    const a = await page(lore, "a1");
    await wiki.updatePage(a, { slug: "a2" });
    await wiki.updatePage(a, { slug: "a3" });
    const b = await page(lore, "b1");
    await wiki.updatePage(b, { slug: "b2" });
    const elsewhere = await page(other, "a1");
    await wiki.updatePage(elsewhere, { slug: "x" });

    const rows = await wiki.bulkImportPages(lore, null, [
      { title: "A1", slug: "a1", sortOrder: 0 },
      { title: "B1", slug: "b1", sortOrder: 0 },
      { title: "New", slug: "new", sortOrder: 0 },
    ]);

    expect(rows.map((r) => r.slug)).toEqual(["a1", "b1", "new"]);
    expect(await aliases()).toEqual([
      { bookId: lore, slug: "a2", pageId: a },
      { bookId: other, slug: "a1", pageId: elsewhere },
    ]);
    expect(await wiki.resolvePageAlias("lore", "a2")).toBe("a3");
    expect(await wiki.resolvePageAlias("other", "a1")).toBe("x");
    expect((await wiki.getPageBySlug("lore", "a3"))?.id).toBe(a);
    expect((await wiki.getPageBySlug("lore", "b2"))?.id).toBe(b);
  });

  it("keeps the alias when the new page is refused", async () => {
    const lore = await book("lore");
    const moved = await page(lore, "first");
    await wiki.updatePage(moved, { slug: "second" });
    await page(lore, "taken");
    await expect(
      wiki.bulkImportPages(lore, null, [
        { title: "F", slug: "first", sortOrder: 0 },
        { title: "T", slug: "taken", sortOrder: 0 },
      ]),
    ).rejects.toMatchObject({ code: "wikiSlugTaken" });
    expect(await aliases()).toEqual([{ bookId: lore, slug: "first", pageId: moved }]);
  });
});
