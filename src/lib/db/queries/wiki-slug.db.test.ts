import { beforeAll, afterAll, describe, expect, it } from "vitest";

// A wiki page in the trash no longer blocks a new page with the same
// address; restoring the old one while the address is taken is refused.

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("wiki slugs unique among live pages (database)", async () => {
  if (!url) return;
  process.env.DATABASE_URL = url;
  const { db } = await import("@/lib/db/client");
  const { sql } = await import("drizzle-orm");
  const { wikiBooks, wikiPages } = await import("@/lib/db/schema");
  const wiki = await import("./wiki");
  let release: () => Promise<void> = async () => {};

  beforeAll(async () => {
    const { lockTestDatabase } = await import("@/lib/db/test-database-lock");
    release = await lockTestDatabase(url);
    await db.execute(sql`TRUNCATE wiki_books RESTART IDENTITY CASCADE`);
  }, 600_000);
  afterAll(async () => {
    await db.execute(sql`TRUNCATE wiki_books RESTART IDENTITY CASCADE`);
    await release();
  });

  it("lets a new page take a trashed page's address, and refuses to restore over it", async () => {
    const [{ id: book }] = await db.insert(wikiBooks).values({ slug: "lore", title: "Lore" }).returning({ id: wikiBooks.id });
    const [{ id: old }] = await db.insert(wikiPages).values({ bookId: book, slug: "dragons", title: "Dragons" }).returning({ id: wikiPages.id });
    await wiki.softDeletePage(old);
    await db.insert(wikiPages).values({ bookId: book, slug: "dragons", title: "Dragons, new" });
    await expect(wiki.restorePage(old)).rejects.toThrow();
  });

  it("search finds the public text and not the GM's spoiler block", async () => {
    const [{ id: book }] = await db.insert(wikiBooks).values({ slug: "gm", title: "GM" }).returning({ id: wikiBooks.id });
    await db.insert(wikiPages).values({
      bookId: book,
      slug: "duke",
      title: "The Duke",
      content: '<p>The duke rules Northwatch.</p><div class="spoiler"><p>He is secretly a vampire.</p></div><p>Visit court.</p>',
    });
    const hits = (q: string) => wiki.searchPages({ q, limit: 10, offset: 0, lang: "en" }).then((r) => r.map((p) => p.slug));
    expect(await hits("Northwatch")).toContain("duke");
    expect(await hits("vampire")).not.toContain("duke");
  });

  it("a spoiler block is left out whole, with the boxes nested in it, and an unclosed one to the end", async () => {
    const [{ id: book }] = await db.insert(wikiBooks).values({ slug: "gm2", title: "GM 2" }).returning({ id: wikiBooks.id });
    const page = (slug: string, content: string) => db.insert(wikiPages).values({ bookId: book, slug, title: slug, content });
    await page(
      "boxed",
      '<p>Harbour town.</p><div class="spoiler" data-label="GM only"><div class="box"><p>Smugglers.</p></div><p>Cellar tunnels.</p></div><p>Fish market.</p>',
    );
    await page(
      "nested",
      '<div class="spoiler"><div class="spoiler"><p>Cultists.</p></div><p>Sacrifice altar.</p></div><p>Old chapel.</p>',
    );
    await page("unclosed", "<p>Mountain pass.</p><div class='spoiler'><div><p>Dragon lair.</p></div><p>Hoard.");
    const hits = (q: string) => wiki.searchPages({ q, limit: 10, offset: 0, lang: "en" }).then((r) => r.map((p) => p.slug));

    expect(await hits("harbour")).toContain("boxed");
    expect(await hits("market")).toContain("boxed");
    expect(await hits("smugglers")).not.toContain("boxed");
    expect(await hits("tunnels")).not.toContain("boxed");

    expect(await hits("chapel")).toContain("nested");
    expect(await hits("cultists")).not.toContain("nested");
    expect(await hits("altar")).not.toContain("nested");

    expect(await hits("mountain")).toContain("unclosed");
    expect(await hits("dragon")).not.toContain("unclosed");
    expect(await hits("hoard")).not.toContain("unclosed");
  });

  it("only an element whose class list holds spoiler is a spoiler block", async () => {
    const strip = async (html: string) => {
      const [row] = Array.from(await db.execute(sql`SELECT public.wiki_strip_spoilers(${html}) AS out`)) as { out: string | null }[];
      return row.out;
    };
    expect(await strip('<div class="spoiler-box">a</div><div class="spoilers">b</div><div data-class="spoiler">c</div>')).toBe(
      '<div class="spoiler-box">a</div><div class="spoilers">b</div><div data-class="spoiler">c</div>',
    );
    expect(await strip('<p>a</p><DIV CLASS="note Spoiler"><p>x</p></DIV><span class=spoiler>y</span><p>b</p>')).toBe("<p>a</p>  <p>b</p>");
    expect(await strip('<section class="spoiler"><section>s</section>t</section>u')).toBe(" u");
    expect(await strip("")).toBe("");
  });

  it("a chapter of another book is refused, a taken slug is named, a trashed book hides its pages", async () => {
    const { wikiChapters } = await import("@/lib/db/schema");
    const [{ id: a }] = await db.insert(wikiBooks).values({ slug: "a", title: "A" }).returning({ id: wikiBooks.id });
    const [{ id: b }] = await db.insert(wikiBooks).values({ slug: "b", title: "B" }).returning({ id: wikiBooks.id });
    const [{ id: chB }] = await db.insert(wikiChapters).values({ bookId: b, slug: "c", title: "C" }).returning({ id: wikiChapters.id });
    await expect(wiki.createPage({ bookId: a, chapterId: chB, slug: "x", title: "X", sortOrder: 0 })).rejects.toThrow(/chapter/);

    await wiki.createPage({ bookId: a, slug: "griffin", title: "Griffin", content: "<p>griffin lore</p>", sortOrder: 0 });
    await expect(
      wiki.bulkImportPages(a, null, [{ title: "G", slug: "griffin", sortOrder: 0 }, { title: "H", slug: "hydra", sortOrder: 0 }]),
    ).rejects.toThrow(/griffin/);

    expect((await wiki.searchPages({ q: "griffin", limit: 10, offset: 0, lang: "en" })).map((p) => p.slug)).toContain("griffin");
    await db.update(wikiBooks).set({ deletedAt: new Date() }).where(sql`id = ${a}`);
    expect((await wiki.searchPages({ q: "griffin", limit: 10, offset: 0, lang: "en" })).map((p) => p.slug)).not.toContain("griffin");
  });
});
