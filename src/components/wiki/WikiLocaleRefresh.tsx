"use client";

import { useEffect, useRef } from "react";
import { usePathname, useRouter } from "next/navigation";
import { BASE_LOCALE } from "@/lib/i18n/locales";
import { publicPath, readPublicPath } from "@/lib/i18n/public-path";
import { useLocaleStore } from "@/stores/locale-store";
import type { Locale } from "@/lib/schemas/preferences";

/**
 * Keeps a public page in the language of its address. `served` is the
 * language the server rendered it in.
 *
 * A reader who has chosen another language than English is sent from an
 * English address to that language's. The proxy does that from the cookie; here it is done for a
 * choice the server did not know of yet: the account's, applied after the
 * page loaded, or one stored before the cookie existed. An address in a
 * language stays in it for everyone.
 *
 * When the address and what was served differ (the router reused a view in
 * the other language), the page is rendered again, once per address.
 */
export function WikiLocaleRefresh({ served }: { served: Locale }): null {
  const router = useRouter();
  const pathname = usePathname();
  const chosen = useLocaleStore((s) => (s.hydrated && s.chosenHere ? s.locale : null));
  const refreshed = useRef<string | null>(null);

  useEffect(() => {
    const address = readPublicPath(pathname);
    if (!address) return;
    if (address.locale === BASE_LOCALE && chosen && chosen !== BASE_LOCALE) {
      router.replace(`${publicPath(address.path, chosen)}${window.location.search}${window.location.hash}`);
      return;
    }
    if (address.locale === served) {
      refreshed.current = null;
      return;
    }
    if (refreshed.current === pathname) return;
    refreshed.current = pathname;
    router.refresh();
  }, [pathname, chosen, served, router]);

  return null;
}
