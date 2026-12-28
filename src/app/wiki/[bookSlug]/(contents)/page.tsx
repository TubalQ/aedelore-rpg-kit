import Link from "next/link";
import { notFound } from "next/navigation";
import { getChaptersByBook, getPagesByBook } from "@/lib/db/queries/wiki";
import { listPublishedCatalog } from "@/lib/db/queries/ready-campaigns";
import { CATALOG_LANG_PARAM, catalogBlurb, parseCatalogLangFilter } from "@/lib/campaign/catalog";
import { loadWikiBook } from "@/lib/wiki/address";
import { wikiBookDescription } from "@/lib/wiki/meta-description";
import { hasReadOnPastGmNotice } from "@/lib/wiki/gm-notice-server";
import { loadActiveSystem } from "@/systems/load";
import { T } from "@/components/ui/t";
import { PendingHint } from "@/components/ui/pending-hint";
import { GmNotice } from "@/components/wiki/GmNotice";
import { WikiLocaleRefresh } from "@/components/wiki/WikiLocaleRefresh";
import { EnglishOnlyBadge } from "@/components/wiki/EnglishOnlyBadge";
import { ReadyCampaignCatalog, type WikiCatalogEntry } from "@/components/wiki/ReadyCampaignCatalog";
import { translate } from "@/lib/i18n";
import { getRequestLocale } from "@/lib/i18n/request-locale";
import { bookReadingOrder, localizeBook, writtenLocales } from "@/lib/wiki/localize";
import type { Locale } from "@/lib/schemas/preferences";
import { languageAlternates } from "@/lib/seo/alternates";
import { publicPath } from "@/lib/i18n/public-path";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ bookSlug: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> };

export async function generateMetadata({ params }: Props) {
  const { bookSlug } = await params;
  const [book, { theme }, locale] = await Promise.all([loadWikiBook(bookSlug), loadActiveSystem(), getRequestLocale()]);
  if (!book) return { title: `${translate("wiki.metaNotFound", locale)} - ${theme.name} Wiki` };
  return { title: `${localizeBook(book, locale).title} - ${theme.name} Wiki`, ...wikiBookDescription(book, locale), alternates: languageAlternates(`/wiki/${encodeURIComponent(bookSlug)}`, locale, writtenLocales(book)) };
}

export default async function BookPage({ params, searchParams }: Props) {
  const [{ bookSlug }, query] = await Promise.all([params, searchParams]);
  // The catalog's language filter: ?lang=sv|en, anything else is every language.
  const catalogLang = parseCatalogLangFilter(query[CATALOG_LANG_PARAM]);
  const [row, locale] = await Promise.all([loadWikiBook(bookSlug), getRequestLocale()]);
  if (!row) notFound();
  const book = localizeBook(row, locale);

  const [chapterRows, pageRows, readOn, catalog] = await Promise.all([
    getChaptersByBook(book.id),
    getPagesByBook(book.id),
    book.gmOnly ? hasReadOnPastGmNotice() : true,
    // The book that lists the ready campaigns: only their name, language and a short description.
    book.listsReadyCampaigns ? listPublishedCatalog() : null,
  ]);
  const catalogEntries: WikiCatalogEntry[] | null =
    catalog?.map((c) => ({ id: c.id, name: c.name, blurb: catalogBlurb(c.description), lang: c.lang })) ?? null;
  // In the reader's language, and in the reader's reading order (the one prev/next walk).
  const { chapters, pages } = bookReadingOrder(chapterRows, pageRows, locale);

  const uncategorized = pages.filter((p) => !p.chapterId);
  const pagesByChapter = new Map<number, typeof pages>();
  for (const page of pages) {
    if (!page.chapterId) continue;
    const list = pagesByChapter.get(page.chapterId) ?? [];
    list.push(page);
    pagesByChapter.set(page.chapterId, list);
  }

  // The chapters and pages with their summaries: in a book written for the
  // game master, behind the spoiler notice.
  const contents = (
    <>
      {chapters.map((chapter) => {
        const chapterPages = pagesByChapter.get(chapter.id) ?? [];
        return (
          <section key={chapter.id} className="mb-8">
            <h2 lang={chapter.lang} className="font-display text-xl text-text-base border-b border-border pb-2 mb-4">
              {chapter.title}
            </h2>
            {chapter.description && (
              <p lang={chapter.lang} className="text-sm text-text-muted mb-4">{chapter.description}</p>
            )}
            {chapterPages.length > 0 ? (
              <PageGrid pages={chapterPages} bookSlug={bookSlug} locale={locale} />
            ) : (
              <p className="text-sm text-text-faint italic"><T k="wiki.noPagesInChapter" /></p>
            )}
          </section>
        );
      })}

      {uncategorized.length > 0 && (
        <section className="mb-8">
          {chapters.length > 0 && (
            <h2 className="font-display text-xl text-text-base border-b border-border pb-2 mb-4">
              <T k="wiki.otherPages" />
            </h2>
          )}
          <PageGrid pages={uncategorized} bookSlug={bookSlug} locale={locale} />
        </section>
      )}

      {pages.length === 0 && !catalogEntries && (
        <p className="text-text-muted py-8 text-center"><T k="wiki.noPagesInBook" /></p>
      )}
    </>
  );

  return (
    <div>
      <WikiLocaleRefresh served={locale} />
      <div className="mb-10">
        <nav className="text-sm text-text-muted mb-4">
          <Link prefetch={false} href={publicPath("/wiki", locale)} className="hover:text-accent-gold transition-colors"><T k="sidebar.wiki" /><PendingHint /></Link>
          <span className="mx-2">›</span>
          <span lang={book.lang} className="text-text-base">{book.title}</span>
        </nav>
        {book.coverImage ? (
          <div className="relative overflow-hidden rounded-2xl border border-border">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={book.coverImage} alt="" className="h-44 w-full object-cover sm:h-60" />
            <div className="absolute inset-0 bg-gradient-to-t from-bg-base via-bg-base/55 to-transparent" />
            <div className="absolute inset-x-0 bottom-0 p-6 sm:p-8">
              <h1 lang={book.lang} className="font-display text-4xl text-accent-gold drop-shadow-[0_2px_8px_rgba(0,0,0,0.6)]">{book.title}</h1>
              {book.description && (
                <p lang={book.lang} className="mt-2 max-w-2xl text-sm text-text-muted drop-shadow">{book.description}</p>
              )}
            </div>
          </div>
        ) : (
          <div className="border-b border-border pb-6">
            <h1 lang={book.lang} className="font-display text-4xl text-accent-gold">{book.title}</h1>
            {book.description && (
              <p lang={book.lang} className="mt-2 max-w-2xl text-text-muted">{book.description}</p>
            )}
          </div>
        )}
      </div>

      {/* Outside the spoiler notice: the catalog shows no campaign's content. */}
      {catalogEntries && <ReadyCampaignCatalog entries={catalogEntries} basePath={publicPath(`/wiki/${bookSlug}`, locale)} lang={catalogLang} />}

      {/* A catalog book without pages of its own has nothing behind a spoiler notice. */}
      {catalogEntries && pages.length === 0 ? null : book.gmOnly ? (
        <GmNotice bookSlug={bookSlug} readOn={readOn}>
          {contents}
        </GmNotice>
      ) : (
        contents
      )}
    </div>
  );
}

type GridPage = { slug: string; title: string; summary: string | null; lang: Locale };

function PageGrid({ pages, bookSlug, locale }: { pages: GridPage[]; bookSlug: string; locale: Locale }) {
  return (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
      {pages.map((page) => (
        <Link prefetch={false}
          key={page.slug}
          href={publicPath(`/wiki/${bookSlug}/${page.slug}`, locale)}
          className="group block p-4 bg-bg-surface border border-border rounded-lg hover:border-accent-gold/40 transition-colors"
        >
          <h3 className="text-sm font-medium text-text-base group-hover:text-accent-gold transition-colors">
            <span lang={page.lang}>{page.title}</span>
            <EnglishOnlyBadge lang={page.lang} locale={locale} />
          </h3>
          {page.summary && (
            <p lang={page.lang} className="mt-1 text-xs text-text-muted line-clamp-2">{page.summary}</p>
          )}
          <PendingHint />
        </Link>
      ))}
    </div>
  );
}
