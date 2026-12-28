"use client";

import { useEffect, type ReactNode } from "react";
import { AddressLocaleContext } from "@/lib/i18n/locale-context";
import type { Locale } from "@/lib/schemas/preferences";
import { useLocaleStore } from "@/stores/locale-store";

/**
 * Around a public page: its labels are in the language of its address
 * (lib/i18n/public-path.ts), whatever this browser has chosen, and so is
 * <html lang>, which the locale store otherwise sets.
 */
export function AddressLocale({ locale, children }: { locale: Locale; children: ReactNode }) {
  const chosen = useLocaleStore((s) => s.locale);
  const hydrated = useLocaleStore((s) => s.hydrated);

  useEffect(() => {
    document.documentElement.lang = locale;
    return () => {
      document.documentElement.lang = useLocaleStore.getState().locale;
    };
  }, [locale, chosen, hydrated]);

  return <AddressLocaleContext.Provider value={locale}>{children}</AddressLocaleContext.Provider>;
}
