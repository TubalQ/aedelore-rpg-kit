import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { isRedirectError } from "next/dist/client/components/redirect-error";
import { getRedirectStatusCodeFromError, getURLFromRedirectError } from "next/dist/client/components/redirect";
import { getAccessFallbackHTTPStatus, isHTTPAccessFallbackError } from "next/dist/client/components/http-access-fallback/http-access-fallback";

// The wiki's segment layouts decide the status before anything is streamed: an
// old address is a 308 to the page where it is now, and a book or page that
// does not exist a 404. Next turns what these layouts throw into the status;
// that it still can (no loading view above them) is loading-placement.test.ts.

const url = process.env.TEST_DATABASE_URL;
let locale: "sv" | "en" = "en";
vi.mock("@/lib/i18n/request-locale", () => ({ getRequestLocale: async () => locale }));

type Outcome = { status: number; location?: string } | "rendered";

async function outcome(render: () => Promise<unknown>): Promise<Outcome> {
  try {
    await render();
    return "rendered";
  } catch (err) {
    if (isRedirectError(err)) return { status: getRedirectStatusCodeFromError(err), location: getURLFromRedirectError(err) };
    if (isHTTPAccessFallbackError(err)) return { status: getAccessFallbackHTTPStatus(err) };
    throw err;
  }
}

describe.skipIf(!url)("wiki address status before streaming (database)", async () => {
  if (!url) return;
  process.env.DATABASE_URL = url;
  const { db } = await import("@/lib/db/client");
  const { sql } = await import("drizzle-orm");
  const { wikiBooks, wikiPages, wikiPageAliases } = await import("@/lib/db/schema");
  const { updatePage } = await import("@/lib/db/queries/wiki");
  const { default: BookLayout } = await import("./[bookSlug]/layout");
  const { default: PageLayout } = await import("./[bookSlug]/[pageSlug]/layout");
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
    await updatePage(id, { slug: "new-name" });
  });
  afterAll(async () => {
    await db.execute(sql`TRUNCATE wiki_books RESTART IDENTITY CASCADE`);
    await release();
  });

  const book = (bookSlug: string) => outcome(() => BookLayout({ children: null, params: Promise.resolve({ bookSlug }) }));
  const page = (bookSlug: string, pageSlug: string) =>
    outcome(() => PageLayout({ children: null, params: Promise.resolve({ bookSlug, pageSlug }) }));

  it("renders a book and a page that exist", async () => {
    expect(await book("lore")).toBe("rendered");
    expect(await page("lore", "new-name")).toBe("rendered");
  });

  it("gives an old address a 308 to the page where it is now", async () => {
    expect(await page("lore", "old-name")).toEqual({ status: 308, location: "/wiki/lore/new-name" });
    locale = "sv";
    expect(await page("lore", "old-name")).toEqual({ status: 308, location: "/sv/wiki/lore/new-name" });
    locale = "en";
  });

  it("gives a Swedish name kept as an alias a 308 to the page's own address", async () => {
    const [{ id, bookId }] = await db.select({ id: wikiPages.id, bookId: wikiPages.bookId }).from(wikiPages);
    await db.insert(wikiPageAliases).values({ bookId, slug: "nytt-namn", pageId: id });
    expect(await page("lore", "nytt-namn")).toEqual({ status: 308, location: "/wiki/lore/new-name" });
  });

  it("gives a book or page that does not exist a 404", async () => {
    expect(await book("no-such-book")).toEqual({ status: 404 });
    expect(await page("lore", "no-such-page")).toEqual({ status: 404 });
  });

  // The book of adventures lists the ready campaigns; its adventure
  // pages are in the wiki trash, and their old addresses are a 404.
  it("renders the book that lists the ready campaigns, and gives its trashed pages a 404", async () => {
    const [{ id: bookId }] = await db
      .insert(wikiBooks)
      .values({ slug: "adventures", title: "Adventures", listsReadyCampaigns: true })
      .returning({ id: wikiBooks.id });
    await db.insert(wikiPages).values({ bookId, slug: "one-shot", title: "One shot", content: "<p>Text.</p>", deletedAt: new Date() });
    expect(await book("adventures")).toBe("rendered");
    expect(await page("adventures", "one-shot")).toEqual({ status: 404 });
  });
});
