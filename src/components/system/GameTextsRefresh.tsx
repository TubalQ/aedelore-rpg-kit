"use client";

import { useEffect, useRef } from "react";
import { usePathname, useRouter } from "next/navigation";
import { TRANSLATED_LOCALES } from "@/lib/i18n/locales";
import { readPublicPath } from "@/lib/i18n/public-path";
import { useLocaleStore } from "@/stores/locale-store";
import type { Locale } from "@/lib/schemas/preferences";

/**
 * Fetches the game data's texts in a language the page was not sent with. The
 * root layout sends those of the request's language only (`served`), and it
 * stays mounted while the reader moves about: after a change of language in
 * the settings, or a link from an English page to a Spanish one, the page is
 * rendered again, once per address and language. Until the texts are here they
 * show in English. Swedish and English are in the data itself.
 */
export function GameTextsRefresh({ served }: { served: Locale }): null {
  const router = useRouter();
  const pathname = usePathname();
  const chosen = useLocaleStore((s) => (s.hydrated ? s.locale : null));
  const here = useRef(new Set<Locale>());
  const asked = useRef<string | null>(null);

  useEffect(() => {
    // The active system keeps every language it has been given (hydratePublicSystem).
    here.current.add(served);
    const shown = readPublicPath(pathname)?.locale ?? chosen;
    if (!shown || !TRANSLATED_LOCALES.includes(shown) || here.current.has(shown)) return;
    const key = `${shown} ${pathname}`;
    if (asked.current === key) return;
    asked.current = key;
    router.refresh();
  }, [served, pathname, chosen, router]);

  return null;
}
