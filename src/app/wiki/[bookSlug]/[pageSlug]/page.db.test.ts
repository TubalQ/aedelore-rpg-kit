import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { isValidElement, type ReactElement, type ReactNode } from "react";
import { renderToString } from "react-dom/server";
import { LOCALE_COOKIE } from "@/lib/i18n/locale-cookie";
import type { Locale } from "@/lib/schemas/preferences";

// The reader's page in each language: the shown version's game tables are
// read (a Swedish version can hold a table the English one does not), prev and
// next walk the book by the titles the reader sees, the notice says when a
// reader in Swedish gets the English version, and the fantasy scripts (which
// rewrite English words) are offered on the English version only.

const url = process.env.TEST_DATABASE_URL;

const cookie: { locale: Locale | null } = { locale: null };
vi.mock("next/headers", () => ({
  headers: async () => new Headers(),
  cookies: async () => ({
    get: (name: string) => (name === LOCALE_COOKIE && cookie.locale ? { name, value: cookie.locale } : undefined),
  }),
}));
vi.mock("next/server", async (original) => ({ ...(await original<typeof import("next/server")>()), after: () => {} }));
vi.mock("@/lib/auth/config", () => ({ auth: async () => null }));
// The creatures kind is read only for a page that shows a creature.
const loadCreatures = vi.hoisted(() => vi.fn());
vi.mock("@/systems/load", async (original) => {
  const load = await original<typeof import("@/systems/load")>();
  loadCreatures.mockImplementation(load.loadCreatures);
  return { ...load, loadCreatures };
});

/** Every element in a server component's tree, through children and element props alike. */
function elements(node: ReactNode): ReactElement<Record<string, unknown>>[] {
  if (Array.isArray(node)) return node.flatMap((n: ReactNode) => elements(n));
  if (!isValidElement<Record<string, unknown>>(node)) return [];
  const inner = Object.values(node.props).flatMap((v) => (Array.isArray(v) || isValidElement(v) ? elements(v as ReactNode) : []));
  return [node, ...inner];
}

describe.skipIf(!url)("the wiki's reader page in English and Swedish (database)", async () => {
  if (!url) return;
  process.env.DATABASE_URL = url;
  const { db } = await import("@/lib/db/client");
  const { sql } = await import("drizzle-orm");
  const { wikiBooks, wikiPages, wikiTranslations } = await import("@/lib/db/schema");
  const { default: WikiPageView } = await import("./page");
  const { WikiBody } = await import("@/components/wiki/WikiBody");
  const { FantasyTranslator } = await import("@/components/wiki/FantasyTranslator");
  const { EnglishOnlyNotice } = await import("@/components/wiki/EnglishOnlyNotice");
  const { WikiPrevNext } = await import("@/components/wiki/WikiPrevNext");
  let release: () => Promise<void> = async () => {};

  beforeAll(async () => {
    const { lockTestDatabase } = await import("@/lib/db/test-database-lock");
    release = await lockTestDatabase(url);
  }, 600_000);
  beforeEach(async () => {
    await db.execute(sql`TRUNCATE wiki_books RESTART IDENTITY CASCADE`);
    loadCreatures.mockClear();
    const [{ id: bookId }] = await db.insert(wikiBooks).values({ slug: "rules", title: "Rules", titleSv: "Regler" }).returning({ id: wikiBooks.id });
    // English: Combat before Lore. Swedish: Lore (no Swedish version) before Strid.
    await db.insert(wikiPages).values([
      {
        bookId,
        slug: "combat",
        title: "Combat",
        content: "<p>Fight.</p>",
        titleSv: "Strid",
        contentSv: '<p>Slåss.</p><div data-game-table="attributes"></div>',
      },
      { bookId, slug: "lore", title: "Lore", content: "<p>Old tales.</p>" },
    ]);
  });
  afterAll(async () => {
    await db.execute(sql`TRUNCATE wiki_books RESTART IDENTITY CASCADE`);
    await release();
  });

  async function view(locale: Locale, pageSlug: string, bookSlug = "rules") {
    cookie.locale = locale;
    const tree = elements(await WikiPageView({ params: Promise.resolve({ bookSlug, pageSlug }) }));
    const of = (type: unknown) => tree.filter((e) => e.type === type);
    const body = of(WikiBody)[0];
    // The language the shown text is written in, as the page tags it.
    const shownLang = tree.find((e) => e.type === "div" && typeof e.props.lang === "string" && elements(e.props.children as ReactNode).includes(body))?.props.lang;
    const nav = of(WikiPrevNext)[0];
    const slug = (p: unknown): string | null => (p && typeof p === "object" && "slug" in p ? String(p.slug) : null);
    return {
      body,
      shownLang,
      html: renderToString(body),
      translator: of(FantasyTranslator).length > 0,
      englishOnly: of(EnglishOnlyNotice).length > 0,
      prev: slug(nav.props.prev),
      next: slug(nav.props.next),
    };
  }

  it("fills a table only the Swedish version holds, without the fantasy scripts", async () => {
    const sv = await view("sv", "combat");
    expect(sv.shownLang).toBe("sv");
    expect(sv.body.props.system).not.toBeNull();
    expect(sv.html).toContain('data-game-table-filled="attributes"');
    expect(sv.translator).toBe(false);
    expect(sv.englishOnly).toBe(false);
  });

  it("shows the English version with the fantasy scripts and reads no game data it does not hold", async () => {
    const en = await view("en", "combat");
    expect(en.shownLang).toBe("en");
    expect(en.body.props.system).toBeNull();
    expect(en.translator).toBe(true);
    expect(en.englishOnly).toBe(false);
  });

  it("tells a reader in Swedish that a page has only its English version", async () => {
    const lore = await view("sv", "lore");
    expect(lore.shownLang).toBe("en");
    expect(lore.englishOnly).toBe(true);
    expect(lore.translator).toBe(true);
  });

  it("walks the book by the titles the reader sees", async () => {
    expect(await view("en", "combat")).toMatchObject({ prev: null, next: "lore" });
    expect(await view("sv", "combat")).toMatchObject({ prev: "lore", next: null });
  });

  it("shows a further language's version whole, its spoilers emptied, and English where there is none", async () => {
    const [combat] = await db.select({ id: wikiPages.id }).from(wikiPages).where(sql`slug = 'combat'`);
    await db.insert(wikiTranslations).values({ kind: "page", pageId: combat.id, locale: "es", title: "Zarpa", content: '<p>Lucha.</p><div class="spoiler"><p>Secreto.</p></div>', sourceHash: "x" });
    const es = await view("es", "combat");
    expect(es.shownLang).toBe("es");
    expect(es.html).toContain("Lucha.");
    expect(es.html).not.toContain("Secreto");
    expect(es).toMatchObject({ translator: false, englishOnly: false, prev: "lore", next: null });
    expect(await view("es", "lore")).toMatchObject({ englishOnly: true, translator: true });
    expect((await view("sv", "combat")).html).toContain("Slåss.");
  });

  it("reads the creatures only for a page that shows one", async () => {
    const { loadCreatureWikiBook } = await import("@/systems/load");
    const bestiary = await loadCreatureWikiBook();
    expect(bestiary).not.toBe("");
    const [{ id: beastBook }] = await db.insert(wikiBooks).values({ slug: bestiary, title: "Bestiary" }).returning({ id: wikiBooks.id });
    await db.insert(wikiPages).values({ bookId: beastBook, slug: "nobody", title: "Nobody", content: "<p>No such beast.</p>" });
    const [{ id: tales }] = await db.insert(wikiBooks).values({ slug: "tales", title: "Tales" }).returning({ id: wikiBooks.id });
    await db.insert(wikiPages).values({ bookId: tales, slug: "wolves", title: "Wolves", content: '<p>Beware.</p><div data-game-table="creature" data-of="dire-wolf"></div>' });

    const lore = await view("en", "lore");
    expect(loadCreatures).not.toHaveBeenCalled();
    expect(lore.body.props.creatures).toBeNull();

    // A creature's stat row on a page of another book.
    const wolves = await view("en", "wolves", "tales");
    expect(loadCreatures).toHaveBeenCalledTimes(1);
    expect(wolves.body.props.creatures).not.toBeNull();

    // A page of the bestiary's book, which shows its own creature when there is one.
    await view("en", "nobody", bestiary);
    expect(loadCreatures).toHaveBeenCalledTimes(2);
  });
});
