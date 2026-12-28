import { after } from "next/server";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getPagesByBook, getChaptersByBook, incrementPageViewCount } from "@/lib/db/queries/wiki";
import { loggableError } from "@/lib/db/loggable-error";
import { loadWikiBook, loadWikiPage, resolveWikiAddress, wikiPagePath } from "@/lib/wiki/address";
import { wikiPageDescription } from "@/lib/wiki/meta-description";
import { hasSystemTables } from "@/lib/wiki/game-tables";
import { hasCreatureTables } from "@/lib/wiki/fill-game-tables";
import { auth } from "@/lib/auth/config";
import { stripSpoilerContent } from "@/lib/wiki/spoilers";
import { hasReadOnPastGmNotice } from "@/lib/wiki/gm-notice-server";
import { loadActiveSystem, loadCreatureWikiBook, loadCreatures } from "@/systems/load";
import { creatureForPage } from "@/lib/domain/creatures";
import { WikiBody } from "@/components/wiki/WikiBody";
import { wikiBodyModel } from "@/lib/wiki/body";
import { WikiLightbox } from "@/components/wiki/WikiLightbox";
import { TableOfContents } from "@/components/wiki/TableOfContents";
import { FantasyTranslator } from "@/components/wiki/FantasyTranslator";
import { GmNotice } from "@/components/wiki/GmNotice";
import { T } from "@/components/ui/t";
import { PendingHint } from "@/components/ui/pending-hint";
import { WikiLocaleRefresh } from "@/components/wiki/WikiLocaleRefresh";
import { EnglishOnlyNotice } from "@/components/wiki/EnglishOnlyNotice";
import { WikiPrevNext } from "@/components/wiki/WikiPrevNext";
import { translate } from "@/lib/i18n";
import { getRequestLocale } from "@/lib/i18n/request-locale";
import { bookReadingOrder, localizeBook, localizePage, writtenLocales } from "@/lib/wiki/localize";
import { languageAlternates } from "@/lib/seo/alternates";
import { publicPath } from "@/lib/i18n/public-path";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ bookSlug: string; pageSlug: string }> };

export async function generateMetadata({ params }: Props) {
  const { bookSlug, pageSlug } = await params;
  const [address, book, { theme }, locale] = await Promise.all([resolveWikiAddress(bookSlug, pageSlug), loadWikiBook(bookSlug), loadActiveSystem(), getRequestLocale()]);
  // Another address is redirected by the layout; its title is the page's.
  const page = address && "movedTo" in address ? await loadWikiPage(bookSlug, address.movedTo) : address?.page;
  if (!page || !book) return { title: `${translate("wiki.metaNotFound", locale)} - ${theme.name} Wiki` };
  return { title: `${localizePage(page, locale).title} - ${theme.name} Wiki`, ...wikiPageDescription(page, book, locale), alternates: languageAlternates(wikiPagePath(bookSlug, page.slug), locale, writtenLocales(page)) };
}

export default async function WikiPageView({ params }: Props) {
  const { bookSlug, pageSlug } = await params;

  // The layout has checked the address (404, or 308 for an old one).
  const [bookRow, page, locale, creatureBook] = await Promise.all([loadWikiBook(bookSlug), loadWikiPage(bookSlug, pageSlug), getRequestLocale(), loadCreatureWikiBook()]);

  if (!bookRow || !page) notFound();
  // The version in the reader's language whole when there is one,
  // the English one otherwise (lib/wiki/localize.ts).
  const book = localizeBook(bookRow, locale);
  const shown = localizePage(page, locale);
  // The creatures kind is read only for a page that shows one: a page of the
  // bestiary's book (its own stat row), or one with a creature's stat row.
  const needsCreatures = creatureBook === bookSlug || hasCreatureTables(shown.content);

  // After the response: an unawaited promise could be dropped, and a
  // failure was an unhandled rejection.
  after(() => incrementPageViewCount(bookSlug, pageSlug).catch((err: unknown) => console.error("[wiki] view count failed", loggableError(err))));

  const [pageRows, chapterRows, session, creatures, system, readOn] = await Promise.all([
    getPagesByBook(book.id),
    getChaptersByBook(book.id),
    auth(),
    needsCreatures ? loadCreatures() : null,
    // The shown version's tables: a translation may hold a table the English one does not.
    hasSystemTables(shown.content) ? loadActiveSystem() : null,
    book.gmOnly ? hasReadOnPastGmNotice() : true,
  ]);

  const canViewSpoilers = session?.user?.isAdmin === true;
  const content = shown.content
    ? canViewSpoilers
      ? shown.content
      : stripSpoilerContent(shown.content)
    : null;

  const creature = creatures ? creatureForPage(creatures, bookSlug, page.slug) : undefined;
  // Sanitized, anchored and localized here, on the server only.
  const body = wikiBodyModel(content, { contentLang: shown.lang, locale, creature: creature && creatures ? { creature, data: creatures } : null });

  // Prev/next traverse the whole book in reading order, the contents page's
  // (chapter order, then page order within each chapter, by the titles the
  // reader sees), so navigation crosses chapter boundaries.
  const { chapters, pages: orderedPages } = bookReadingOrder(chapterRows, pageRows, locale);
  const chapter = page.chapterId ? chapters.find((c) => c.id === page.chapterId) ?? null : null;
  const currentIndex = orderedPages.findIndex((p) => p.slug === page.slug);
  const prevPage = currentIndex > 0 ? orderedPages[currentIndex - 1] : null;
  const nextPage =
    currentIndex >= 0 && currentIndex < orderedPages.length - 1 ? orderedPages[currentIndex + 1] : null;

  // The page's text: in a book written for the game master, behind the
  // spoiler notice. The title and the way through the book stay outside it.
  const pageBody = (
    <>
      {page.tags && page.tags.length > 0 && (
        <div className="flex flex-wrap gap-2 mb-6">
          {page.tags.map((tag) => (
            <Link prefetch={false}
              key={tag}
              href={publicPath(`/wiki/search?tag=${encodeURIComponent(tag)}`, locale)}
              className="px-2 py-0.5 text-xs bg-bg-elevated text-text-muted border border-border rounded hover:text-accent-gold hover:border-accent-gold/40 transition-colors"
            >
              {tag}
              <PendingHint />
            </Link>
          ))}
        </div>
      )}

      {/* Hopfällbar TOC för mobil/platta - sidospalten är dold <lg. */}
      <TableOfContents items={body.toc} variant="inline" />

      <div lang={shown.lang}>
        <WikiBody
          model={body}
          locale={locale}
          creatures={creatures}
          system={system}
        />
      </div>
      <WikiLightbox />
    </>
  );

  return (
    <div className="flex gap-8">
      <WikiLocaleRefresh served={locale} />
      <div className="min-w-0 flex-1">
      <nav className="text-sm text-text-muted mb-6">
        <Link prefetch={false} href={publicPath("/wiki", locale)} className="hover:text-accent-gold transition-colors"><T k="sidebar.wiki" /><PendingHint /></Link>
        <span className="mx-2">&rsaquo;</span>
        <Link prefetch={false} href={publicPath(`/wiki/${bookSlug}`, locale)} className="hover:text-accent-gold transition-colors"><span lang={book.lang}>{book.title}</span><PendingHint /></Link>
        {chapter && (
          <>
            <span className="mx-2">&rsaquo;</span>
            <span lang={chapter.lang} className="text-text-muted">{chapter.title}</span>
          </>
        )}
        <span className="mx-2">&rsaquo;</span>
        <span lang={shown.lang} className="text-text-base">{shown.title}</span>
      </nav>

      <article>
        <div className="flex items-center justify-between mb-6">
          <h1 lang={shown.lang} className="font-display text-3xl text-accent-gold">{shown.title}</h1>
          {/* The fantasy scripts rewrite English words, so only the English version has them. */}
          {shown.lang === "en" && <FantasyTranslator />}
        </div>

        {locale !== shown.lang && <EnglishOnlyNotice />}

        {book.gmOnly ? (
          <GmNotice bookSlug={bookSlug} readOn={readOn}>
            {pageBody}
          </GmNotice>
        ) : (
          pageBody
        )}
      </article>

      <WikiPrevNext bookSlug={bookSlug} prev={prevPage} next={nextPage} locale={locale} />
      </div>
      <TableOfContents items={body.toc} />
    </div>
  );
}
