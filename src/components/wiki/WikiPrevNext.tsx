import Link from "next/link";
import { T } from "@/components/ui/t";
import { PendingHint } from "@/components/ui/pending-hint";
import { EnglishOnlyBadge } from "@/components/wiki/EnglishOnlyBadge";
import type { Locale } from "@/lib/schemas/preferences";
import { publicPath } from "@/lib/i18n/public-path";

type Neighbour = { slug: string; title: string; lang: Locale };

/** The previous and next page of the book in reading order, at the foot of a page. */
export function WikiPrevNext({ bookSlug, prev, next, locale }: { bookSlug: string; prev: Neighbour | null; next: Neighbour | null; locale: Locale }) {
  if (!prev && !next) return null;
  return (
    <nav className="mt-14 grid gap-4 border-t border-border pt-8 sm:grid-cols-2">
      {prev ? (
        <Link prefetch={false}
          href={publicPath(`/wiki/${bookSlug}/${prev.slug}`, locale)}
          className="group rounded-lg border border-border bg-bg-surface p-4 transition-colors hover:border-accent-gold/40"
        >
          <span className="block text-xs text-text-faint">&larr; <T k="wiki.previous" /></span>
          <span className="mt-1 block font-display text-lg text-text-base transition-colors group-hover:text-accent-gold">
            <span lang={prev.lang}>{prev.title}</span>
            <EnglishOnlyBadge lang={prev.lang} locale={locale} />
          </span>
          <PendingHint />
        </Link>
      ) : <div className="hidden sm:block" />}
      {next ? (
        <Link prefetch={false}
          href={publicPath(`/wiki/${bookSlug}/${next.slug}`, locale)}
          className="group rounded-lg border border-border bg-bg-surface p-4 text-right transition-colors hover:border-accent-gold/40"
        >
          <span className="block text-xs text-text-faint"><T k="wiki.next" /> &rarr;</span>
          <span className="mt-1 block font-display text-lg text-text-base transition-colors group-hover:text-accent-gold">
            <span lang={next.lang}>{next.title}</span>
            <EnglishOnlyBadge lang={next.lang} locale={locale} />
          </span>
          <PendingHint />
        </Link>
      ) : <div className="hidden sm:block" />}
    </nav>
  );
}
