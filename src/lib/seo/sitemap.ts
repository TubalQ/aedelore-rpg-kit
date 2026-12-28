import type { MetadataRoute } from "next";
import { publicPath } from "@/lib/i18n/public-path";
import { LOCALES, type Locale } from "@/lib/schemas/preferences";
import { writtenLocales, type Translatable } from "@/lib/wiki/localize";
import { languageAddresses } from "./alternates";

type SitemapBook = Translatable & { slug: string };
type SitemapPage = Translatable & { bookSlug: string; slug: string; updatedAt: Date };

/** The later of the dates, or undefined without any. */
function latest(pages: readonly SitemapPage[]): Date | undefined {
  return pages.length > 0 ? new Date(Math.max(...pages.map((p) => p.updatedAt.getTime()))) : undefined;
}

/**
 * Every public page, in each language it is written in, each address naming
 * the others: the landing, the book page when there is a book to offer, the
 * wiki with its books and pages, and the privacy page. `lastModified` only
 * where it is known: a wiki page's own time, and for a book and the wiki the
 * time of the page changed last.
 */
export function buildSitemap(origin: string, books: readonly SitemapBook[], pages: readonly SitemapPage[], { bookPage = false }: { bookPage?: boolean } = {}): MetadataRoute.Sitemap {
  const absolute = (path: string): string => new URL(path, origin).href;
  const entry = (path: string, lastModified?: Date, written: readonly Locale[] = LOCALES): MetadataRoute.Sitemap => {
    const time = lastModified && { lastModified };
    if (written.length < 2) return [{ url: absolute(path), ...time }];
    const languages = Object.fromEntries(Object.entries(languageAddresses(path, written)).map(([lang, address]) => [lang, absolute(address)]));
    return written.map((locale) => ({ url: absolute(publicPath(path, locale)), ...time, alternates: { languages } }));
  };
  return [
    ...entry("/"),
    ...(bookPage ? entry("/book") : []),
    ...entry("/wiki", latest(pages)),
    ...books.flatMap((book) => {
      const own = pages.filter((p) => p.bookSlug === book.slug);
      const path = `/wiki/${encodeURIComponent(book.slug)}`;
      return [...entry(path, latest(own), writtenLocales(book)), ...own.flatMap((p) => entry(`${path}/${encodeURIComponent(p.slug)}`, p.updatedAt, writtenLocales(p)))];
    }),
    ...entry("/privacy"),
  ];
}
