import { cache } from "react";
import { cookies, headers } from "next/headers";
import type { Locale } from "@/lib/schemas/preferences";
import { ADDRESS_LOCALE_HEADER, LOCALE_COOKIE, VISIT_LOCALE_COOKIE, parseLocale } from "./locale-cookie";

/**
 * The language of this request, read once. A public page has its address's
 * (the proxy names it in a header). Any other page has the reader's choice
 * (the cookie the locale store writes), else the language of the public pages
 * read in this browser session, else English. Never Accept-Language and never
 * the account: the account sync in the browser calls setLocale, which writes
 * the cookie.
 */
export const getRequestLocale = cache(async (): Promise<Locale> => {
  const address = parseLocale((await headers()).get(ADDRESS_LOCALE_HEADER) ?? undefined);
  if (address) return address;
  const jar = await cookies();
  return parseLocale(jar.get(LOCALE_COOKIE)?.value) ?? parseLocale(jar.get(VISIT_LOCALE_COOKIE)?.value) ?? "en";
});
