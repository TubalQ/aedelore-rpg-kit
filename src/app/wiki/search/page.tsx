import Link from "next/link";
import { searchPagesForReaders, getBooks } from "@/lib/db/queries/wiki";
import { WikiSearchParamsSchema } from "@/lib/schemas/wiki";
import { loadActiveSystem } from "@/systems/load";
import { gameTableSearchTexts } from "@/lib/wiki/fill-game-tables";
import { T } from "@/components/ui/t";
import { PendingHint } from "@/components/ui/pending-hint";
import { WikiLocaleRefresh } from "@/components/wiki/WikiLocaleRefresh";
import { EnglishOnlyBadge } from "@/components/wiki/EnglishOnlyBadge";
import { translate } from "@/lib/i18n";
import { getRequestLocale } from "@/lib/i18n/request-locale";
import { localizeBook, localizePage } from "@/lib/wiki/localize";
import { publicPath } from "@/lib/i18n/public-path";

export const dynamic = "force-dynamic";

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

export async function generateMetadata() {
  const [{ theme }, locale] = await Promise.all([loadActiveSystem(), getRequestLocale()]);
  return { title: `${translate("wiki.searchHeading", locale)} - ${theme.name} Wiki` };
}

export default async function WikiSearchPage({ searchParams }: Props) {
  const sp = await searchParams;
  const q = typeof sp.q === "string" ? sp.q.trim() : "";
  const tag = typeof sp.tag === "string" ? sp.tag.trim() || undefined : undefined;
  // The same validation as the API: a bad value means no search, not a 500.
  const parsed = WikiSearchParamsSchema.safeParse({
    q: q || " ",
    bookId: typeof sp.bookId === "string" && sp.bookId ? sp.bookId : undefined,
    tag,
    limit: 50,
  });
  const bookId = parsed.success ? parsed.data.bookId : undefined;

  const hasQuery = parsed.success && (q.length > 0 || !!tag);

  const locale = await getRequestLocale();
  // The search covers English, Swedish and the reader's language; the hits are shown in the reader's.
  const [hits, bookRows] = await Promise.all([
    hasQuery
      ? // A page is also found by a name in a table it shows from the game data.
        searchPagesForReaders({ q, bookId, tag, limit: 50, offset: 0, lang: locale }, q ? gameTableSearchTexts(await loadActiveSystem(), locale) : [])
      : Promise.resolve([]),
    getBooks(),
  ]);

  const results = hits.map((h) => localizePage(h, locale));
  const bookMap = new Map(bookRows.map((b) => [b.id, localizeBook(b, locale)]));

  return (
    <div className="max-w-4xl mx-auto">
      <WikiLocaleRefresh served={locale} />
      <h1 className="font-display text-2xl text-accent-gold mb-6">
        {tag ? (
          <T k="wiki.taggedWith" vars={{ tag }} />
        ) : q ? (
          <T k="wiki.resultsFor" vars={{ q }} />
        ) : (
          <T k="wiki.searchHeading" />
        )}
      </h1>

      {/* A search that could not run (a bad value) says "no results", not
          "enter a search term" under a "Results for" heading. */}
      {!q && !tag && (
        <p className="text-text-muted"><T k="wiki.searchPrompt" /></p>
      )}

      {(q || tag) && results.length === 0 && (
        <p className="text-text-muted"><T k="wiki.noResults" /></p>
      )}

      {results.length > 0 && (
        <div className="space-y-3">
          {results.map((page) => {
            const book = bookMap.get(page.bookId);
            return (
              <Link prefetch={false}
                key={page.id}
                href={publicPath(`/wiki/${book?.slug ?? "unknown"}/${page.slug}`, locale)}
                className="group block p-4 bg-bg-surface border border-border rounded-lg hover:border-accent-gold/40 transition-colors"
              >
                <div className="flex items-baseline gap-2">
                  <h2 className="text-sm font-medium text-text-base group-hover:text-accent-gold transition-colors">
                    <span lang={page.lang}>{page.title}</span>
                    <EnglishOnlyBadge lang={page.lang} locale={locale} />
                  </h2>
                  {book && (
                    <span lang={book.lang} className="text-xs text-text-faint">{book.title}</span>
                  )}
                  {page.gmOnly && (
                    <span className="rounded border border-accent-gold/40 px-1.5 py-0.5 text-[10px] text-accent-gold">
                      <T k="wiki.gmBadge" />
                    </span>
                  )}
                </div>
                {page.summary && (
                  <p lang={page.lang} className="mt-1 text-xs text-text-muted line-clamp-2">{page.summary}</p>
                )}
                <PendingHint />
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}
