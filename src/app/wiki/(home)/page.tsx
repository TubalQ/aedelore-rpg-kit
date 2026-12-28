import Link from "next/link";
import { getBooks, getRecentPages } from "@/lib/db/queries/wiki";
import { T } from "@/components/ui/t";
import { TimeAgo } from "@/components/ui/time-ago";
import { loadActiveSystem } from "@/systems/load";
import { auth } from "@/lib/auth/config";
import { PendingHint } from "@/components/ui/pending-hint";
import { LegacyHashRedirect } from "@/components/wiki/LegacyHashRedirect";
import { WikiLocaleRefresh } from "@/components/wiki/WikiLocaleRefresh";
import { EnglishOnlyBadge } from "@/components/wiki/EnglishOnlyBadge";
import { translate } from "@/lib/i18n";
import { getRequestLocale } from "@/lib/i18n/request-locale";
import { byShownOrder, localizeBook, localizePage } from "@/lib/wiki/localize";
import { languageAlternates } from "@/lib/seo/alternates";
import { publicPath } from "@/lib/i18n/public-path";

export const dynamic = "force-dynamic";

// Leather colour cycle for the book covers (see .wb-* in globals.css). Cycles
// across the shelf so books vary like real spines.
const LEATHERS = ["wb-ox", "wb-for", "wb-nav", "wb-aub", "wb-tan", "wb-sla"] as const;

export async function generateMetadata() {
  const [{ theme }, locale] = await Promise.all([loadActiveSystem(), getRequestLocale()]);
  return {
    title: `${translate("sidebar.wiki", locale)} - ${theme.name}`,
    description: translate("wiki.metaDescription", locale, { name: theme.name }),
    alternates: languageAlternates("/wiki", locale),
  };
}

export default async function WikiIndexPage() {
  const [{ theme }, bookRows, recentRows, session, locale] = await Promise.all([
    loadActiveSystem(),
    getBooks(),
    getRecentPages(8),
    auth(),
    getRequestLocale(),
  ]);
  const isAdmin = !!session?.user?.isAdmin;
  const books = bookRows.map((b) => localizeBook(b, locale)).sort(byShownOrder(locale));
  const recentPages = recentRows.map(({ book, ...p }) => ({
    ...localizePage(p, locale),
    book: localizeBook(book, locale),
  }));
  const refresh = <WikiLocaleRefresh served={locale} />;

  if (books.length === 0) {
    return (
      <div className="text-center py-20">
        {refresh}
        <h1 className="font-display text-3xl text-accent-gold mb-4">{theme.name} Wiki</h1>
        {isAdmin ? (
          <>
            <p className="text-text-muted mb-6"><T k="wiki.emptyAdmin" /></p>
            <Link prefetch={false}
              href="/wiki-admin"
              className="inline-block rounded-md bg-accent-gold px-5 py-3 text-sm font-semibold text-bg-base transition-all hover:brightness-110"
            >
              <T k="wiki.openEditor" />
              <PendingHint />
            </Link>
          </>
        ) : (
          <p className="text-text-muted"><T k="wiki.noBooks" /></p>
        )}
      </div>
    );
  }

  return (
    <div>
      {refresh}
      <LegacyHashRedirect bookSlugs={books.map((b) => b.slug)} />
      <div className="mb-10 flex items-end justify-between gap-4 border-b border-border pb-6">
        <div>
          <p className="font-display text-xs uppercase tracking-[0.22em] text-accent-gold/70"><T k="wiki.codex" /></p>
          <h1 className="mt-1 font-display text-4xl text-accent-gold">{theme.name} Wiki</h1>
        </div>
        {isAdmin && (
          <Link prefetch={false}
            href="/wiki-admin"
            className="shrink-0 rounded-md border border-border px-3 py-1.5 text-xs font-semibold text-text-muted transition-colors hover:border-accent-gold hover:text-accent-gold"
          >
            <T k="wiki.manage" />
            <PendingHint />
          </Link>
        )}
      </div>

      {recentPages.length > 0 && (
        <section className="mb-10">
          <h2 className="font-display text-lg text-text-base mb-4"><T k="wiki.recentUpdates" /></h2>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {recentPages.map((p) => (
              <Link prefetch={false}
                key={p.id}
                href={publicPath(`/wiki/${p.book.slug}/${p.slug}`, locale)}
                className="group block p-3 bg-bg-surface border border-border rounded-lg hover:border-accent-gold/40 transition-colors"
              >
                <p className="text-sm font-medium text-text-base group-hover:text-accent-gold transition-colors truncate">
                  <span lang={p.lang}>{p.title}</span>
                  <EnglishOnlyBadge lang={p.lang} locale={locale} />
                </p>
                <p className="text-[10px] text-text-faint mt-1 truncate">{p.book.title}</p>
                <p className="text-[10px] text-text-faint mt-0.5"><TimeAgo date={p.updatedAt} /></p>
                <PendingHint />
              </Link>
            ))}
          </div>
        </section>
      )}

      <h2 className="font-display text-lg text-text-base mb-6"><T k="wiki.books" /></h2>
      <div className="wiki-shelf grid grid-cols-2 gap-x-6 gap-y-9 sm:grid-cols-3 lg:grid-cols-4">
        {books.map((book, i) => (
          <Link prefetch={false}
            key={book.id}
            href={publicPath(`/wiki/${book.slug}`, locale)}
            className={`wikibook group ${LEATHERS[i % LEATHERS.length]}`}
            title={book.title}
          >
            <span className="wikibook__block">
              <span className="wikibook__pages" />
              <span className="wikibook__cover">
                {book.coverImage && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={book.coverImage} alt="" className="wikibook__art" />
                )}
              </span>
              <span className="wikibook__spine" />
              {book.coverImage ? (
                <span className="wikibook__cap">
                  <span className="wikibook__cap-title">{book.title}</span>
                </span>
              ) : (
                <>
                  <span className="wikibook__frame" />
                  <span className="wikibook__inner">
                    <span className="wikibook__orn" aria-hidden="true">❦</span>
                    <span className="wikibook__title">{book.title}</span>
                    <span className="wikibook__orn" aria-hidden="true">✦</span>
                  </span>
                </>
              )}
            </span>
            <PendingHint />
          </Link>
        ))}
      </div>
    </div>
  );
}
