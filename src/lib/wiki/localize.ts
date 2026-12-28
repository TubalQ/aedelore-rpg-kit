import { BASE_LOCALE } from "@/lib/i18n/locales";
import { LOCALES, type Locale } from "@/lib/schemas/preferences";
import { WIKI_LOCALIZED, type SvKey } from "@/lib/schemas/wiki";

// The wiki's rows carry every language: English in the base keys (`title`),
// Swedish beside it (`titleSv`), and each further language under its code in
// `translations` (wiki_translations). What a reader or a caller of the
// public API is shown is one of them, whole: the version in the reader's
// language when the row has one, the English one otherwise. Never a Swedish
// title over an English text. The shown row keeps the base keys (`title`,
// `content`, ...), loses every `*Sv` key and `translations`, and says in
// `lang` which language it holds.

/** A row's version in one further language; a field the query did not read is left out. */
export interface WikiTranslation {
  title: string;
  description?: string | null;
  summary?: string | null;
  content?: string | null;
  /** When the version was written, in ms: read where the text is cached by its time (public-view.ts). */
  updatedAt?: number;
}

/** A row's versions in the further languages, by language; empty for none. */
export type WikiTranslations = Partial<Record<Locale, WikiTranslation>>;

/** What says which languages a row has. The type requires both, so a query that forgets one does not compile. */
export type Translatable = { titleSv: string | null; translations: WikiTranslations };

/** A row as shown: the base keys hold the chosen language, no *Sv key, no `translations`, and `lang`. */
export type Localized<T, K extends string> = Omit<T, SvKey<K> | "translations"> & { lang: Locale };

/** A row's version in `locale`, as its base keys would hold it, or null when it has none. */
function versionOf(row: Translatable, fields: readonly string[], locale: Locale): Record<string, unknown> | null {
  if (locale === BASE_LOCALE) return null;
  if (locale !== "sv") {
    const translation = row.translations[locale];
    return translation ? { ...translation } : null;
  }
  if (row.titleSv === null) return null;
  const stored: Record<string, unknown> = { ...row };
  return Object.fromEntries(fields.map((field) => [field, stored[`${field}Sv`]]));
}

/** The languages a row really exists in, in the order of LOCALES: the addresses it has for a search engine. */
export function writtenLocales(row: Translatable): Locale[] {
  return LOCALES.filter((locale) => locale === BASE_LOCALE || versionOf(row, ["title"], locale) !== null);
}

export function localizeRow<T extends Translatable, K extends string>(
  row: T,
  fields: readonly K[],
  locale: Locale,
): Localized<T, K> {
  const version = versionOf(row, fields, locale);
  const out: Record<string, unknown> = { ...row };
  for (const field of fields) {
    if (version && field in row) out[field] = version[field] ?? null;
    delete out[`${field}Sv`];
  }
  delete out.translations;
  // The shown text's own time, where the query reads it: a new translation of
  // an unchanged page is a new text.
  if (typeof version?.updatedAt === "number" && out.updatedAt instanceof Date) {
    out.updatedAt = new Date(Math.max(out.updatedAt.getTime(), version.updatedAt));
  }
  out.lang = version ? locale : BASE_LOCALE;
  return out as Localized<T, K>;
}

type BookFields = (typeof WIKI_LOCALIZED.book)[number];
type ChapterFields = (typeof WIKI_LOCALIZED.chapter)[number];
type PageFields = (typeof WIKI_LOCALIZED.page)[number];

export function localizeBook<T extends Translatable>(row: T, locale: Locale): Localized<T, BookFields> {
  return localizeRow(row, WIKI_LOCALIZED.book, locale);
}

export function localizeChapter<T extends Translatable>(row: T, locale: Locale): Localized<T, ChapterFields> {
  return localizeRow(row, WIKI_LOCALIZED.chapter, locale);
}

export function localizePage<T extends Translatable>(row: T, locale: Locale): Localized<T, PageFields> {
  return localizeRow(row, WIKI_LOCALIZED.page, locale);
}

/**
 * The reader's order of shown rows: by sortOrder, then by the title as shown,
 * in the reader's alphabet. The queries order by the English title, which a
 * list of translated titles would otherwise keep.
 */
export function byShownOrder(locale: Locale): (a: { sortOrder: number; title: string }, b: { sortOrder: number; title: string }) => number {
  return (a, b) => a.sortOrder - b.sortOrder || a.title.localeCompare(b.title, locale);
}

type OrderedChapter = Translatable & { id: number; sortOrder: number; title: string };
type OrderedPage = Translatable & { chapterId: number | null; sortOrder: number; title: string };

/**
 * A book in the reader's reading order, as its contents page lists it: the
 * chapters by byShownOrder, and the pages chapter by chapter in that order
 * (pages outside a chapter last), each chapter's pages by byShownOrder. Prev
 * and next walk the pages in this order, across chapter boundaries.
 */
export function bookReadingOrder<C extends OrderedChapter, P extends OrderedPage>(
  chapterRows: readonly C[],
  pageRows: readonly P[],
  locale: Locale,
): { chapters: Localized<C, ChapterFields>[]; pages: Localized<P, PageFields>[] } {
  const order = byShownOrder(locale);
  const chapters = chapterRows.map((c) => localizeChapter(c, locale)).sort(order);
  const rank = new Map(chapters.map((c, i) => [c.id, i]));
  const rankOf = (p: { chapterId: number | null }): number => (p.chapterId != null ? rank.get(p.chapterId) ?? Infinity : Infinity);
  const pages = pageRows.map((p) => localizePage(p, locale)).sort((a, b) => rankOf(a) - rankOf(b) || order(a, b));
  return { chapters, pages };
}
