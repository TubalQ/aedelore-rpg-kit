import { textLocale, translate } from "@/lib/i18n";
import { LOCALE_INFO, languageName } from "@/lib/i18n/locales";
import { publicPath } from "@/lib/i18n/public-path";
import type { Locale } from "@/lib/schemas/preferences";
import type { BookEdition } from "@/lib/schemas/system-data";

// The book's numbers and words in the reader's language: the landing's
// book section and the book page say them the same way.

/** A page count or a size in megabytes, written the reader's way (53, 1,5 MB in Swedish). */
export function bookNumber(n: number, reader: Locale): string {
  return new Intl.NumberFormat(LOCALE_INFO[reader].tag, { maximumFractionDigits: 1 }).format(n);
}

/** An edition's version day (yyyy-mm-dd) as a date in the reader's language. */
export function bookDate(iso: string, reader: Locale): string {
  return new Intl.DateTimeFormat(LOCALE_INFO[reader].tag, { dateStyle: "long", timeZone: "UTC" }).format(new Date(`${iso}T00:00:00Z`));
}

/** A language's name inside a sentence in `textLang`: "English", "engelska", "inglés". */
function languageInSentence(lang: Locale, textLang: Locale): string {
  return new Intl.DisplayNames([LOCALE_INFO[textLang].tag], { type: "language" }).of(lang) ?? LOCALE_INFO[lang].label;
}

/**
 * The download button: the size, and the language too when the file is not in
 * the reader's. The name and the number are in the language the text is
 * shown in: English while the reader's language lacks the text, so the button
 * never reads "Download free (PDF, 53 MB, in inglés)".
 */
export function downloadLabel(lang: Locale, edition: BookEdition, reader: Locale): string {
  if (lang === reader) return translate("bookPage.download", reader, { size: bookNumber(edition.sizeMb, textLocale("bookPage.download", reader)) });
  const textLang = textLocale("bookPage.downloadIn", reader);
  return translate("bookPage.downloadIn", reader, { size: bookNumber(edition.sizeMb, textLang), language: languageInSentence(lang, textLang) });
}

/** The landing's line under the book's heading, with the page count of the edition shown. */
export function bookPagesText(edition: BookEdition, reader: Locale): string {
  return translate("landing.bookText", reader, { pages: bookNumber(edition.pages, textLocale("landing.bookText", reader)) });
}

/** The line for an edition in another language: "In Spanish: 300 pages, 20 MB", "På engelska: ...". */
export function otherEditionLabel(lang: Locale, edition: BookEdition, reader: Locale): string {
  const textLang = textLocale("bookPage.otherEdition", reader);
  return translate("bookPage.otherEdition", reader, {
    language: languageInSentence(lang, textLang),
    pages: bookNumber(edition.pages, textLang),
    size: bookNumber(edition.sizeMb, textLang),
  });
}

/** The fact "Language": the edition's language named in the language the label is shown in. */
export function editionLanguageFact(lang: Locale, reader: Locale): string {
  return languageName(lang, textLocale("bookPage.factLanguage", reader));
}

/** The address that downloads an edition (counted) or, with `sheet`, its character sheet (not counted). */
export function bookHref(lang: Locale, sheet = false): string {
  return `/api/book?lang=${lang}${sheet ? "&sheet=1" : ""}`;
}

/** A way from the book page into the game: a page, or a file to download. */
export interface StartWay {
  readonly href: string;
  readonly title: string;
  readonly text: string;
  /** A file to download rather than a page. */
  readonly file?: boolean;
}

/**
 * The book page's ways to start playing, in the reader's language: the wiki
 * book that lists the ready adventures (when there is one), the edition's
 * character sheet to print (when it has one) and the wiki.
 */
export function bookStartWays(adventuresBook: string | null, lang: Locale, edition: BookEdition, reader: Locale): StartWay[] {
  const t = (key: Parameters<typeof translate>[0], vars?: Record<string, string>): string => translate(key, reader, vars);
  return [
    ...(adventuresBook ? [{ href: publicPath(`/wiki/${encodeURIComponent(adventuresBook)}`, reader), title: t("bookPage.adventures"), text: t("bookPage.adventuresText") }] : []),
    ...(edition.sheet
      ? [{ href: bookHref(lang, true), title: t("bookPage.sheet"), text: t("bookPage.sheetText", { size: bookNumber(edition.sheet.sizeMb, reader) }), file: true }]
      : []),
    { href: publicPath("/wiki", reader), title: t("bookPage.wiki"), text: t("bookPage.wikiText") },
  ];
}
