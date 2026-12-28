import type { Metadata } from "next";
import { BASE_LOCALE } from "@/lib/i18n/locales";
import { publicPath } from "@/lib/i18n/public-path";
import { LOCALES, type Locale } from "@/lib/schemas/preferences";

/** A public page's address in each language it is `written` in, for hreflang. The English one is also for any other language. */
export function languageAddresses(path: string, written: readonly Locale[] = LOCALES): Partial<Record<Locale | "x-default", string>> {
  return { ...Object.fromEntries(written.map((locale) => [locale, publicPath(path, locale)])), "x-default": path };
}

/**
 * A public page's own address and its addresses in the languages it is
 * `written` in (every one, unless said). In another language the reader gets
 * the English text, so there the English address is the one to index.
 */
export function languageAlternates(path: string, locale: Locale, written: readonly Locale[] = LOCALES): NonNullable<Metadata["alternates"]> {
  const canonical = publicPath(path, written.includes(locale) ? locale : BASE_LOCALE);
  return written.length > 1 ? { canonical, languages: languageAddresses(path, written) } : { canonical };
}
