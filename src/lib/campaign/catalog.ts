import type { TranslationKey } from "@/lib/i18n";
import type { CatalogStatus } from "@/lib/schemas/ready-campaign";
import { LOCALES, type Locale } from "@/lib/schemas/preferences";

// The catalog of ready campaigns: what its statuses and languages are
// called, and its short description as the public wiki lists it (never the
// campaign's content).

/** What each catalog status is called. */
export const CATALOG_STATUS_LABEL_KEYS: Record<CatalogStatus, TranslationKey> = {
  draft: "publishedCampaign.statusDraft",
  published: "publishedCampaign.statusPublished",
};

/** The URL parameter that filters a list of ready campaigns on language. */
export const CATALOG_LANG_PARAM = "lang";

/**
 * The language filter in the URL: ?lang= and one of LOCALES. No parameter, or any
 * other value, is null: every language.
 */
export function parseCatalogLangFilter(value: string | readonly string[] | null | undefined): Locale | null {
  const one = typeof value === "string" ? value : null;
  return LOCALES.find((l) => l === one) ?? null;
}

/** The ready campaigns in the filter's language; every one without a filter. */
export function filterByCatalogLang<T extends { lang: Locale }>(list: readonly T[], filter: Locale | null): readonly T[] {
  return filter ? list.filter((c) => c.lang === filter) : list;
}

/** The address of a list with the language filter set (null: every language). */
export function catalogLangFilterHref(basePath: string, filter: Locale | null): string {
  return filter ? `${basePath}?${CATALOG_LANG_PARAM}=${filter}` : basePath;
}

/** The most characters of a ready campaign's description the wiki shows. */
export const CATALOG_BLURB_MAX = 280;

const ELLIPSIS = "...";

/**
 * The first paragraph of a description (up to the first blank line), cut at
 * CATALOG_BLURB_MAX characters on a word boundary with "..." after it.
 */
export function catalogBlurb(description: string | null | undefined): string {
  const first = (description ?? "").trim().split(/\n\s*\n/)[0]?.replace(/\s+/g, " ").trim() ?? "";
  if (first.length <= CATALOG_BLURB_MAX) return first;
  const cut = first.slice(0, CATALOG_BLURB_MAX - ELLIPSIS.length + 1);
  const space = cut.lastIndexOf(" ");
  const kept = (space > 0 ? cut.slice(0, space) : cut.slice(0, CATALOG_BLURB_MAX - ELLIPSIS.length)).replace(/[\s,.;:]+$/, "");
  return `${kept}${ELLIPSIS}`;
}
