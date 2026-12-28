"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { usePageLocale, useT } from "@/lib/i18n";
import { PendingHint } from "@/components/ui/pending-hint";
import { publicPath, readPublicPath } from "@/lib/i18n/public-path";

/**
 * The wiki's own "not found", inside the wiki's header (so its search stays),
 * in the voice of the wiki. Below a book that exists (`inBook`), it
 * also leads back to that book; the book's slug is the first part of the
 * address after /wiki, since a not-found view gets no params.
 */
export function WikiNotFound({ inBook = false }: { inBook?: boolean }): React.ReactElement {
  const { t } = useT();
  const locale = usePageLocale();
  const path = readPublicPath(usePathname() ?? "")?.path ?? "";
  const book = inBook ? /^\/wiki\/([^/]+)/.exec(path)?.[1] : undefined;

  return (
    <div className="flex min-h-[40vh] flex-col items-center justify-center gap-4 px-4 py-10 text-center">
      <p className="font-display text-xs uppercase tracking-[0.22em] text-accent-gold/70">Codex</p>
      <h1 className="font-display text-2xl text-accent-gold sm:text-3xl">{t("wiki.notFoundTitle")}</h1>
      <p className="max-w-md text-sm text-text-muted">{t("wiki.notFoundText")}</p>
      <div className="flex flex-wrap justify-center gap-3">
        {book && (
          <Link
            prefetch={false}
            href={publicPath(`/wiki/${book}`, locale)}
            className="rounded-lg bg-accent-gold/20 px-4 py-2 text-sm text-accent-gold hover:bg-accent-gold/30"
          >
            {t("wiki.backToBook")}
            <PendingHint />
          </Link>
        )}
        <Link
          prefetch={false}
          href={publicPath("/wiki", locale)}
          className="rounded-lg border border-border px-4 py-2 text-sm text-text-muted hover:text-text-base"
        >
          {t("wiki.backToWiki")}
          <PendingHint />
        </Link>
      </div>
    </div>
  );
}
