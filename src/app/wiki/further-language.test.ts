import { describe, expect, it, vi } from "vitest";
import type { Locale } from "@/lib/schemas/preferences";
import type { WikiTranslations } from "@/lib/wiki/localize";

// What the wiki's pages ask for and say about themselves in each language:
// the addresses for search engines are only those the page is written
// in, and the search is in the reader's language.

const reader = vi.hoisted(() => ({ locale: "es" as Locale }));
const row = (slug: string, titleSv: string | null, translations: WikiTranslations) => ({
  id: 1, bookId: 1, chapterId: null, slug, title: slug, description: null, content: "<p>Text.</p>", summary: "Text.",
  titleSv, descriptionSv: null, summarySv: null, contentSv: titleSv && "<p>Text.</p>", translations, gmOnly: false, listsReadyCampaigns: false,
});
const ROWS = {
  english: row("english", null, {}),
  swedish: row("swedish", "Svensk", {}),
  spanish: row("spanish", null, { es: { title: "Pagina", summary: "Texto.", content: "<p>Texto.</p>" } }),
};
const find = (slug: string) => Object.values(ROWS).find((r) => r.slug === slug) ?? null;
const searchPagesForReaders = vi.hoisted(() => vi.fn(async (..._args: unknown[]) => []));
vi.mock("@/lib/db/queries/wiki", () => ({
  searchPagesForReaders,
  getBooks: async () => [],
  getChaptersByBook: async () => [],
  getPagesByBook: async () => [],
  incrementPageViewCount: async () => {},
  getReaderBookBySlug: async (slug: string) => find(slug),
  getPageBySlug: async (_book: string, slug: string) => find(slug),
  resolvePageAlias: async () => null,
}));
vi.mock("@/lib/db/queries/ready-campaigns", () => ({ listPublishedCatalog: async () => [] }));
vi.mock("@/lib/i18n/request-locale", () => ({ getRequestLocale: async () => reader.locale }));
vi.mock("@/systems/load", async () => {
  const { activeSystem } = await import("@/systems");
  return { loadActiveSystem: async () => activeSystem, loadCreatures: async () => ({ creatures: [] }) };
});
vi.mock("@/lib/auth/config", () => ({ auth: async () => null }));

const page = await import("./[bookSlug]/[pageSlug]/page");
const contents = await import("./[bookSlug]/(contents)/page");
const search = await import("./search/page");

describe("a wiki page's addresses for search engines", () => {
  const CASES = [
    ["english", undefined],
    ["swedish", ["en", "sv", "x-default"]],
    ["spanish", ["en", "es", "x-default"]],
  ] as const;
  type Meta = Awaited<ReturnType<typeof page.generateMetadata>>;
  const addresses = (meta: Meta) => {
    const alternates = "alternates" in meta ? meta.alternates : undefined;
    return { canonical: alternates?.canonical, languages: alternates?.languages && Object.keys(alternates.languages).sort() };
  };

  it.each(CASES)("are those the %s page is written in", async (slug, expected) => {
    const meta = await page.generateMetadata({ params: Promise.resolve({ bookSlug: "spanish", pageSlug: slug }) });
    expect(addresses(meta)).toEqual({ languages: expected, canonical: slug === "spanish" ? "/es/wiki/spanish/spanish" : `/wiki/spanish/${slug}` });
  });

  it.each(CASES)("are those the %s book is written in", async (slug, expected) => {
    const meta = await contents.generateMetadata({ params: Promise.resolve({ bookSlug: slug }), searchParams: Promise.resolve({}) });
    expect(addresses(meta)).toEqual({ languages: expected, canonical: slug === "spanish" ? "/es/wiki/spanish" : `/wiki/${slug}` });
  });
});

describe("the wiki's search page", () => {
  it.each(["sv", "en", "es"] as const)("searches in the reader's language, %s", async (locale) => {
    reader.locale = locale;
    searchPagesForReaders.mockClear();
    await search.default({ searchParams: Promise.resolve({ q: "cazando" }) });
    expect(searchPagesForReaders).toHaveBeenCalledWith(expect.objectContaining({ q: "cazando", lang: locale }), expect.any(Array));
    reader.locale = "es";
  });
});
