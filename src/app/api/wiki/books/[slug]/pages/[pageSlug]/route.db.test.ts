import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

// The public API for one page answers an old address (wiki_page_aliases) with
// a real 308 and a relative Location to where the page is now, and an address
// with no page with a real 404. MCP's read_wiki_page follows the 308.

vi.mock("@/lib/auth/api-auth", () => ({ apiAuth: async () => null, sessionAuth: async () => null }));

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("GET /api/wiki/books/[slug]/pages/[pageSlug] (database)", async () => {
  if (!url) return;
  process.env.DATABASE_URL = url;
  const { db } = await import("@/lib/db/client");
  const { sql } = await import("drizzle-orm");
  const { wikiBooks, wikiPages } = await import("@/lib/db/schema");
  const { updatePage } = await import("@/lib/db/queries/wiki");
  const { GET } = await import("./route");
  let release: () => Promise<void> = async () => {};

  beforeAll(async () => {
    const { lockTestDatabase } = await import("@/lib/db/test-database-lock");
    release = await lockTestDatabase(url);
  }, 600_000);
  beforeEach(async () => {
    await db.execute(sql`TRUNCATE wiki_books RESTART IDENTITY CASCADE`);
    const [{ id: bookId }] = await db.insert(wikiBooks).values({ slug: "lore", title: "Lore" }).returning({ id: wikiBooks.id });
    const [{ id }] = await db
      .insert(wikiPages)
      .values({ bookId, slug: "old-name", title: "Old", content: "<p>Text.</p>" })
      .returning({ id: wikiPages.id });
    await updatePage(id, { slug: "new-name", title: "New" });
  });
  afterAll(async () => {
    await db.execute(sql`TRUNCATE wiki_books RESTART IDENTITY CASCADE`);
    await release();
  });

  const get = (slug: string, pageSlug: string) =>
    GET(new NextRequest(`http://test/api/wiki/books/${slug}/pages/${pageSlug}`), { params: Promise.resolve({ slug, pageSlug }) });

  it("gives the page at its address", async () => {
    const res = await get("lore", "new-name");
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ slug: "new-name", title: "New" });
  });

  it("answers an old address with a 308 to the page where it is now", async () => {
    const res = await get("lore", "old-name");
    expect(res.status).toBe(308);
    expect(res.headers.get("location")).toBe("/api/wiki/books/lore/pages/new-name");
    expect(await res.json()).toMatchObject({ slug: "new-name" });
  });

  it("answers an address with no page, or a book that does not exist, with a 404", async () => {
    expect((await get("lore", "no-such-page")).status).toBe(404);
    expect((await get("no-such-book", "old-name")).status).toBe(404);
  });
});
