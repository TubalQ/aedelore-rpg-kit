import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { stripWikiSpoilers } from "@/lib/wiki/summary.mjs";

// A page's summaries come from its texts: every write of a page's text
// derives summary from content and summary_sv from content_sv
// (lib/wiki/summary.mjs), a write that leaves a text alone leaves its summary,
// and a summary a request body still sends is dropped. The spoiler rule the
// summary uses is the search vector's: stripWikiSpoilers gives what
// public.wiki_strip_spoilers gives. The reference SQL for the whole summary is
// held equal to the JavaScript by wiki-summary-sql.db.test.ts.

const url = process.env.TEST_DATABASE_URL;
const STAMP = new Date("2026-03-04T05:06:07.000Z");
const drizzleDir = join(process.cwd(), "drizzle");
const journal = JSON.parse(readFileSync(join(drizzleDir, "meta", "_journal.json"), "utf8")) as { entries: { tag: string }[] };
// The newest migration that defines the summary function: running an older
// one here would put its rules back in the shared test database.
const summariesMigration = journal.entries
  .map((e) => readFileSync(join(drizzleDir, `${e.tag}.sql`), "utf8"))
  .findLast((text) => /FUNCTION public\.wiki_derive_summary\(html text\)/.test(text));
if (!summariesMigration) throw new Error("no migration in the journal defines public.wiki_derive_summary(html text)");

describe.skipIf(!url)("wiki page summaries derived on save (database)", async () => {
  if (!url) return;
  process.env.DATABASE_URL = url;
  const { db } = await import("@/lib/db/client");
  const { sql, eq } = await import("drizzle-orm");
  const { wikiBooks, wikiPages } = await import("@/lib/db/schema");
  const { CreatePageSchema, UpdatePageSchema, BulkImportPageSchema } = await import("@/lib/schemas/wiki");
  const wiki = await import("./wiki");
  let release: () => Promise<void> = async () => {};

  const book = async (slug: string) => (await db.insert(wikiBooks).values({ slug, title: slug }).returning({ id: wikiBooks.id }))[0].id;
  const summariesOf = async (id: number) =>
    (await db.select({ summary: wikiPages.summary, summarySv: wikiPages.summarySv }).from(wikiPages).where(eq(wikiPages.id, id)))[0];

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

  it("the migration gives every stored page, in the trash too, the summaries its texts give, leaves updated_at, and a second run changes nothing", async () => {
    const notices: string[] = [];
    const run = async (): Promise<void> => {
      const { default: postgres } = await import("postgres");
      const client = postgres(url, { max: 1, onnotice: (n) => notices.push(String(n.message)) });
      try {
        await client.unsafe(summariesMigration.replaceAll("--> statement-breakpoint", ""));
      } finally {
        await client.end();
      }
    };
    const lore = await book("lore");
    await db.insert(wikiPages).values([
      { bookId: lore, slug: "old", title: "Old", content: "<h2>Wolves</h2><p>Wolves hunt.</p>", summary: "Pool = 1D10 per point", titleSv: "Gammal", contentSv: "<p>Vargar jagar.</p>", summarySv: "Gammalt utdrag", createdAt: STAMP, updatedAt: STAMP },
      { bookId: lore, slug: "trashed", title: "Trashed", content: "<p>Gone for now.</p>", summary: null, deletedAt: STAMP, createdAt: STAMP, updatedAt: STAMP },
      { bookId: lore, slug: "tables", title: "Tables", content: "<table><tr><td>Sword</td></tr></table>", summary: "Sword | 1D6", createdAt: STAMP, updatedAt: STAMP },
      { bookId: lore, slug: "beast", title: "Beast", content: "<p><em>From the bestiary of the old hunter</em></p><p><strong>Habitat:</strong> Caves<br><strong>Threat:</strong> 5</p><p>It hunts at night.</p>", summary: "From the bestiary", createdAt: STAMP, updatedAt: STAMP },
    ]);

    await run();
    const rows = await db.select().from(wikiPages).orderBy(wikiPages.id);
    expect(rows.map((r) => [r.summary, r.summarySv])).toEqual([["Wolves hunt.", "Vargar jagar."], ["Gone for now.", null], [null, null], ["It hunts at night.", null]]);
    expect(rows.every((r) => r.updatedAt.getTime() === STAMP.getTime())).toBe(true);
    expect(notices.filter((n) => n.startsWith("data: wiki summaries"))).toEqual([expect.stringMatching(/: 4 pages$/)]);

    notices.length = 0;
    await run();
    expect(await db.select().from(wikiPages).orderBy(wikiPages.id)).toEqual(rows);
    expect(notices.filter((n) => n.startsWith("data: wiki summaries"))).toEqual([expect.stringMatching(/: 0 pages$/)]);
  }, 60_000);

  it("derives both summaries when a page is created, never the body's", async () => {
    const lore = await book("lore");
    const body = CreatePageSchema.parse({
      bookId: lore,
      slug: "wolf",
      title: "Wolf",
      summary: "Typed by hand.",
      summarySv: "Skrivet för hand.",
      content: '<h2>Wolves</h2><p>Wolves hunt in packs.</p><div class="spoiler"><p>The den is under the mill.</p></div>',
      titleSv: "Varg",
      contentSv: "<h2>Vargar</h2><p>Vargar jagar i flock. Lyan är hemlig.</p>",
    });
    const created = await wiki.createPage(body);
    expect(created).toMatchObject({ summary: "Wolves hunt in packs.", summarySv: "Vargar jagar i flock. Lyan är hemlig." });
    expect(await summariesOf(created.id)).toEqual({ summary: "Wolves hunt in packs.", summarySv: "Vargar jagar i flock. Lyan är hemlig." });

    const bare = await wiki.createPage({ bookId: lore, slug: "empty", title: "Empty", sortOrder: 0 });
    expect(await summariesOf(bare.id)).toEqual({ summary: null, summarySv: null });
  });

  it("derives a summary again when its text is saved, and leaves it when the text is left alone", async () => {
    const lore = await book("lore");
    const { id } = await wiki.createPage({ bookId: lore, slug: "bear", title: "Bear", content: "<p>Bears sleep.</p>", sortOrder: 0 });

    await wiki.updatePage(id, UpdatePageSchema.parse({ content: "<p>Bears <em>fish</em>.</p>", summary: "Typed by hand." }));
    expect(await summariesOf(id)).toEqual({ summary: "Bears fish.", summarySv: null });

    await wiki.updatePage(id, UpdatePageSchema.parse({ titleSv: "Björn", contentSv: "<p>Björnar fiskar.</p>" }));
    expect(await summariesOf(id)).toEqual({ summary: "Bears fish.", summarySv: "Björnar fiskar." });

    // No text in the update: a summary the body sends changes nothing.
    await wiki.updatePage(id, UpdatePageSchema.parse({ title: "Brown bear", summary: "Typed.", summarySv: "Skrivet." }));
    expect(await summariesOf(id)).toEqual({ summary: "Bears fish.", summarySv: "Björnar fiskar." });

    // A text emptied, or a Swedish version removed, takes its summary with it.
    await wiki.updatePage(id, { content: "<p></p>" });
    await wiki.updatePage(id, { titleSv: null, contentSv: null });
    expect(await summariesOf(id)).toEqual({ summary: null, summarySv: null });
  });

  it("derives the summary of each page of a bulk import", async () => {
    const lore = await book("lore");
    const body = BulkImportPageSchema.parse({
      bookId: lore,
      pages: [
        { slug: "a", title: "A", content: "<p>First page.</p>", summary: "Typed." },
        { slug: "b", title: "B" },
      ],
    });
    const rows = await wiki.bulkImportPages(body.bookId, body.chapterId, body.pages);
    expect(await Promise.all(rows.map((r) => summariesOf(r.id)))).toEqual([
      { summary: "First page.", summarySv: null },
      { summary: null, summarySv: null },
    ]);
  });

  it("cuts spoilers as public.wiki_strip_spoilers does", async () => {
    const cases = [
      '<p>harbour</p><div class="spoiler"><p>smugglers</p></div><p>market</p>',
      '<p>chapel</p><div class="spoiler"><div><p>cultists</p></div><div class="spoiler">x</div><p>altar</p></div>',
      '<p>mountain</p><div class="spoiler"><p>dragon</p><p>hoard</p>',
      '<div class="spoiler-box">a</div><div class="spoilers">b</div><div data-class="spoiler">c</div>',
      '<p>a</p><DIV CLASS="note Spoiler"><p>x</p></DIV><span class=spoiler>y</span><p>b</p>',
      '<section class="spoiler"><section>s</section>t</section>u',
      "<p>a</p><aside class='x spoiler' id=\"q\">y</aside><p>b</p><details class=spoiler/>",
      '<div-x class="spoiler"><div-x>in</div-x></div-x>out<x- class="spoiler">y</x->z',
      "<p>åäö \u{1F409}</p><p class=\"spoiler\">dold</p><p>kvar</p>",
      "",
    ];
    for (const html of cases) {
      const [row] = Array.from(await db.execute(sql`SELECT public.wiki_strip_spoilers(${html}) AS out`)) as { out: string }[];
      expect(stripWikiSpoilers(html), html).toBe(row.out);
    }
  });
});
