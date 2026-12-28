"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { legacyWikiPathFromHash } from "@/lib/wiki/legacy-links";
import { usePageLocale } from "@/lib/i18n";
import { publicPath } from "@/lib/i18n/public-path";

/**
 * On the wiki index: a v1 address (/wiki#book/page, from an old bookmark or a
 * shared link) is sent on to the v2 page, replacing the history entry so that
 * Back does not return to the index. Renders nothing.
 */
export function LegacyHashRedirect({ bookSlugs }: { bookSlugs: readonly string[] }): null {
  const router = useRouter();
  const locale = usePageLocale();
  const books = bookSlugs.join(" ");

  useEffect(() => {
    const to = legacyWikiPathFromHash(window.location.hash, books.split(" "));
    if (to) router.replace(publicPath(to, locale));
  }, [router, books, locale]);

  return null;
}
