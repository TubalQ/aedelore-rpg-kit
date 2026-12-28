import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

// The public wiki API serves a page's game tables as HTML tables from the game
// data, in each of the three ways the MCP reads a page (by id, by address and
// a whole book), and leaves the void stages a placeholder, which the MCP fills
// itself. The stored page keeps its placeholders, and search finds a page by
// the names in its tables (the MCP's search_wiki). With no system_data rows
// the game data is the bundled seed. With `?lang=sv` every table is in
// Swedish, also on a page that falls back to English: the tables follow the reader, not the page.

vi.mock("@/lib/auth/api-auth", () => ({ apiAuth: async () => null, sessionAuth: async () => null }));

// The bundled bestiary has no Swedish texts yet: the first creature gets some.
const NAME_SV = "Nattkorp";
const TRAIT_SV = "Anfaller aldrig.";
vi.mock("@/systems/load", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/systems/load")>();
  return {
    ...real,
    loadCreatures: async () => {
      const data = await real.loadCreatures();
      const [first, ...rest] = data.creatures;
      return { ...data, creatures: [{ ...first, nameSv: NAME_SV, traitsSv: first.traits.map((_, i) => (i === 0 ? TRAIT_SV : `Särdrag ${i}.`)) }, ...rest] };
    },
  };
});

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("game tables in the public wiki API (database)", async () => {
  if (!url) return;
  process.env.DATABASE_URL = url;
  const { db } = await import("@/lib/db/client");
  const { sql } = await import("drizzle-orm");
  const { wikiBooks, wikiPages } = await import("@/lib/db/schema");
  const { activeSystem } = await import("@/systems");
  const { loadCreatures } = await import("@/systems/load");
  const { translate } = await import("@/lib/i18n");
  const { gameTablePlaceholder } = await import("@/lib/wiki/game-tables");
  const byId = await import("./pages/[id]/route");
  const byAddress = await import("./books/[slug]/pages/[pageSlug]/route");
  const book = await import("./books/[slug]/route");
  const search = await import("./search/route");
  let release: () => Promise<void> = async () => {};
  let pageId = 0;

  const CONTENT = '<h2>Ammo</h2><div data-game-table="ammunition"></div><p>Then.</p><div data-game-table="void-stages"></div>';

  beforeAll(async () => {
    const { lockTestDatabase } = await import("@/lib/db/test-database-lock");
    release = await lockTestDatabase(url);
  }, 600_000);
  beforeEach(async () => {
    await db.execute(sql`TRUNCATE wiki_books RESTART IDENTITY CASCADE`);
    const [{ id: bookId }] = await db.insert(wikiBooks).values({ slug: "rules", title: "Rules" }).returning({ id: wikiBooks.id });
    [{ id: pageId }] = await db.insert(wikiPages).values({ bookId, slug: "gear", title: "Gear", content: CONTENT }).returning({ id: wikiPages.id });
    await db.insert(wikiPages).values({ bookId, slug: "plain", title: "Plain", content: "<p>No tables.</p>", sortOrder: 1 });
  });
  afterAll(async () => {
    await db.execute(sql`TRUNCATE wiki_books RESTART IDENTITY CASCADE`);
    await release();
  });

  const expectFilled = (content: unknown): void => {
    expect(typeof content).toBe("string");
    const html = String(content);
    expect(html.startsWith("<h2>Ammo</h2><table>\n<thead><tr><th>Item</th>")).toBe(true);
    for (const a of activeSystem.weapons.ammunition) expect(html).toContain(`<td>${a.name}</td>`);
    expect(html).not.toContain('data-game-table="ammunition"');
    expect(html.endsWith('<p>Then.</p><div data-game-table="void-stages"></div>')).toBe(true);
  };

  it("fills the tables of a page read by id and by address", async () => {
    const one = await byId.GET(new NextRequest(`http://test/api/wiki/pages/${pageId}`), { params: Promise.resolve({ id: String(pageId) }) });
    expect(one.status).toBe(200);
    expectFilled((await one.json()).content);
    const two = await byAddress.GET(new NextRequest("http://test/api/wiki/books/rules/pages/gear"), {
      params: Promise.resolve({ slug: "rules", pageSlug: "gear" }),
    });
    expect(two.status).toBe(200);
    expectFilled((await two.json()).content);
    const [{ content }] = Array.from(await db.execute(sql`SELECT content FROM wiki_pages WHERE id = ${pageId}`)) as { content: string }[];
    expect(content).toBe(CONTENT);
  });

  it("fills the tables of a whole book, leaves a page without tables as it is, and sends no text without full=1", async () => {
    const res = await book.GET(new NextRequest("http://test/api/wiki/books/rules?full=1"), { params: Promise.resolve({ slug: "rules" }) });
    expect(res.status).toBe(200);
    const pages = (await res.json()).pages as { slug: string; content?: string }[];
    expectFilled(pages.find((p) => p.slug === "gear")?.content);
    expect(pages.find((p) => p.slug === "plain")?.content).toBe("<p>No tables.</p>");
    const tree = await book.GET(new NextRequest("http://test/api/wiki/books/rules"), { params: Promise.resolve({ slug: "rules" }) });
    expect(((await tree.json()).pages as { content?: string }[]).every((p) => p.content === undefined)).toBe(true);
  });

  it("finds a page by a Swedish word in a table it shows, which its English rows do not have", async () => {
    const [{ id: bookId }] = Array.from(await db.execute(sql`SELECT id FROM wiki_books WHERE slug = 'rules'`)) as { id: number }[];
    await db.insert(wikiPages).values({ bookId, slug: "stats", title: "Stats", content: `<p>Numbers.</p>${gameTablePlaceholder("attributes")}`, sortOrder: 2 });
    const strength = activeSystem.attributes.attributes[activeSystem.attributes.attributeNames[0]];
    expect(strength.labelSv).toBeTruthy();
    expect(strength.labelSv).not.toBe(strength.name);
    const res = await search.GET(new NextRequest(`http://test/api/wiki/search?q=${encodeURIComponent(String(strength.labelSv))}`), undefined);
    expect(res.status).toBe(200);
    expect(((await res.json()) as { slug: string }[]).map((p) => p.slug)).toEqual(["stats"]);
  });

  describe("in the language asked for", () => {
    let watcher = "";
    let svName = "";
    let enName = "";
    const TABLES = (slug: string): string => `${gameTablePlaceholder("creature", slug)}${gameTablePlaceholder("shields")}`;

    beforeEach(async () => {
      const creature = (await loadCreatures()).creatures[0];
      watcher = creature.slug;
      svName = String(creature.nameSv);
      enName = creature.name;
      const [{ id: bookId }] = Array.from(await db.execute(sql`SELECT id FROM wiki_books WHERE slug = 'rules'`)) as { id: number }[];
      // One page with a Swedish version, one without (it falls back to English).
      await db.insert(wikiPages).values([
        { bookId, slug: "both", title: "Both", content: `<p>English.</p>${TABLES(watcher)}`, titleSv: "Båda", contentSv: `<p>Svenska.</p>${TABLES(watcher)}`, sortOrder: 3 },
        { bookId, slug: "english", title: "English", content: `<p>Only English.</p>${TABLES(watcher)}`, sortOrder: 4 },
      ]);
    });

    const read = async (pageSlug: string, query = ""): Promise<{ lang: string; content: string }> => {
      const res = await byAddress.GET(new NextRequest(`http://test/api/wiki/books/rules/pages/${pageSlug}${query}`), {
        params: Promise.resolve({ slug: "rules", pageSlug }),
      });
      expect(res.status).toBe(200);
      return res.json();
    };
    const idOf = async (slug: string): Promise<number> =>
      (Array.from(await db.execute(sql`SELECT id FROM wiki_pages WHERE slug = ${slug}`)) as { id: number }[])[0].id;
    const expectSwedish = (html: string): void => {
      expect(html).toContain(`<tr><td>${translate("gameTable.name", "sv")}</td><td>${svName}</td></tr>`);
      expect(html).toContain(`<tr><td>${translate("creature.tier", "sv")}</td>`);
      expect(html).toContain(TRAIT_SV);
      expect(html).toContain(`<th>${translate("gameTable.name", "sv")}</th>`);
      expect(html).not.toContain("data-game-table=");
    };
    const expectEnglish = (html: string): void => {
      expect(html).toContain(`<tr><td>${translate("gameTable.name", "en")}</td><td>${enName}</td></tr>`);
      expect(html).toContain(`<tr><td>${translate("creature.tier", "en")}</td>`);
      expect(html).not.toContain(svName);
      expect(html).not.toContain(TRAIT_SV);
      expect(html).toContain(`<th>${translate("gameTable.name", "en")}</th>`);
    };

    it("fills the creature's stat row and the data tables in Swedish for lang=sv", async () => {
      const page = await read("both", "?lang=sv");
      expect(page.lang).toBe("sv");
      expect(page.content.startsWith("<p>Svenska.</p>")).toBe(true);
      expectSwedish(page.content);
    });

    it("fills them in Swedish on a page that came in English because it has no Swedish version", async () => {
      const page = await read("english", "?lang=sv");
      expect(page.lang).toBe("en");
      expect(page.content.startsWith("<p>Only English.</p>")).toBe(true);
      expectSwedish(page.content);
      const id = await idOf("english");
      const one = await byId.GET(new NextRequest(`http://test/api/wiki/pages/${id}?lang=sv`), { params: Promise.resolve({ id: String(id) }) });
      expect(one.status).toBe(200);
      expectSwedish((await one.json()).content);
      const res = await book.GET(new NextRequest("http://test/api/wiki/books/rules?full=1&lang=sv"), { params: Promise.resolve({ slug: "rules" }) });
      const pages = (await res.json()).pages as { slug: string; lang: string; content: string }[];
      const english = pages.find((p) => p.slug === "english");
      expect(english?.lang).toBe("en");
      expectSwedish(String(english?.content));
    });

    it("fills them in English without lang", async () => {
      for (const slug of ["both", "english"]) {
        const page = await read(slug);
        expect(page.lang).toBe("en");
        expectEnglish(page.content);
      }
    });
  });
});
