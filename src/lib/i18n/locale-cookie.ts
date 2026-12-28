import { LocaleSchema, type Locale } from "@/lib/schemas/preferences";

// The reader's language as the server sees it. The locale store writes this
// cookie whenever the language changes (the settings page, the wiki's switch,
// the account sync), so the server renders the wiki and the app's labels in
// that language from the first byte. The server reads it through
// getRequestLocale (request-locale.ts); missing or invalid means English. No
// next/headers here: the browser side imports this file too.

export const LOCALE_COOKIE = "aedelore-locale";
/**
 * The language of the public pages a visitor without a choice has read, when
 * it is not English, for the browser session, so the sign-in that follows is
 * in that language too.
 * Set by the proxy. It is no choice: it never sends anyone to another address.
 */
export const VISIT_LOCALE_COOKIE = "aedelore-visit-locale";
/** The request header that names the language of a public page's address. Only the proxy sets it. */
export const ADDRESS_LOCALE_HEADER = "x-aedelore-address-locale";
/** A year: the choice lasts until it is changed or forgotten. */
export const LOCALE_COOKIE_MAX_AGE = 31_536_000;

/** The cookie that holds the language, as document.cookie takes it. */
export function localeCookie(locale: Locale, secure: boolean): string {
  return `${LOCALE_COOKIE}=${locale}; Path=/; Max-Age=${LOCALE_COOKIE_MAX_AGE}; SameSite=Lax${secure ? "; Secure" : ""}`;
}

/** The cookie that removes the choice again. */
export function clearedLocaleCookie(secure: boolean): string {
  return `${LOCALE_COOKIE}=; Path=/; Max-Age=0; SameSite=Lax${secure ? "; Secure" : ""}`;
}

/** The language a cookie value names, or null for none or an unknown one. */
export function parseLocale(value: string | undefined): Locale | null {
  const parsed = LocaleSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}
