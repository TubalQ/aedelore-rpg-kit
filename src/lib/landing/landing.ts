import { BASE_LOCALE } from "@/lib/i18n/locales";
import { LOCALES, type Locale } from "@/lib/schemas/preferences";
import type { BookEdition } from "@/lib/schemas/system-data";
import type { LandingConfig } from "@/systems/types";

/** The wiki page a race card links to: the race's name, lower case, spaces as dashes. */
export const raceWikiSlug = (name: string): string => name.toLowerCase().replace(/ /g, "-");

/** Where the landing's art lives (theme and cinematic images are file names under it). */
export const LANDING_ART = "/uploads/images/gallery/2025-09/scaled-1680-";

type Book = Pick<NonNullable<LandingConfig["book"]>, "file" | "fileSv" | "editions">;

/** The book a reader gets: the language it is in, its file under uploads/book/, and its edition when the book has editions. */
export interface ShownBook {
  readonly lang: Locale;
  readonly file: string;
  readonly edition: BookEdition | null;
}

/** The language of the Swedish file (`fileSv`) of a book without editions. */
const SV_FILE_LANG: Locale = "sv";

/**
 * The book a reader in `locale` gets: the edition in that language; else the
 * old Swedish file (`fileSv`) for a Swedish reader when there is one, so a
 * book whose Swedish edition was never added (migration 0117 adds none when
 * /system-admin had changed that file) still offers the admin's Swedish file;
 * else the English edition, else the old English file. The button's text says
 * which language the file is in, so a reader in another language is told.
 */
export function bookFor(book: Book, locale: Locale): ShownBook {
  const own = book.editions?.[locale];
  if (own) return { lang: locale, file: own.file, edition: own };
  if (locale === SV_FILE_LANG && book.fileSv !== undefined) return { lang: SV_FILE_LANG, file: book.fileSv, edition: null };
  const base = book.editions?.[BASE_LOCALE];
  if (base) return { lang: BASE_LOCALE, file: base.file, edition: base };
  return { lang: BASE_LOCALE, file: book.file, edition: null };
}

/**
 * The edition the book page shows a reader: theirs, else the English one,
 * even where the landing serves a reader an old file without an edition.
 */
export function pageEdition(book: Book, locale: Locale): (ShownBook & { readonly edition: BookEdition }) | null {
  const own = book.editions?.[locale];
  if (own) return { lang: locale, file: own.file, edition: own };
  const base = book.editions?.[BASE_LOCALE];
  return base ? { lang: BASE_LOCALE, file: base.file, edition: base } : null;
}

/** The book's editions other than the one in `shown`, in the order of the languages. */
export function otherEditions(book: Pick<Book, "editions">, shown: Locale): { readonly lang: Locale; readonly edition: BookEdition }[] {
  return LOCALES.flatMap((lang) => {
    const edition = book.editions?.[lang];
    return lang !== shown && edition ? [{ lang, edition }] : [];
  });
}
