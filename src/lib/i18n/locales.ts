import { LOCALES, type Locale } from "@/lib/schemas/preferences";

/** The language everything is written in first: what has no translation is shown in it. */
export const BASE_LOCALE = "en" satisfies Locale;

export interface LocaleInfo {
  /** The language's name in itself. */
  readonly label: string;
  /** The short code the closed language menu shows. */
  readonly code: string;
  readonly flag: string;
  /** The BCP 47 tag for dates and numbers. */
  readonly tag: string;
  /** Postgres' text search configuration. */
  readonly searchConfig: string;
  /** What a public page's address begins with; empty for the base language alone. */
  readonly prefix: "" | `/${Locale}`;
}

/**
 * Everything the code needs to know about a language, in one place. A new one
 * is added to LOCALES, here, as a dictionary in dictionaries.ts and to the CHECK on
 * campaigns.catalog_lang, wiki_translations.locale and
 * system_data_translations.locale (schema.ts, a migration
 * that only widens them).
 */
export const LOCALE_INFO: Record<Locale, LocaleInfo> = {
  sv: { label: "Svenska", code: "SV", flag: "🇸🇪", tag: "sv-SE", searchConfig: "swedish", prefix: "/sv" },
  en: { label: "English", code: "EN", flag: "🇬🇧", tag: "en-GB", searchConfig: "english", prefix: "" },
  es: { label: "Español", code: "ES", flag: "🇪🇸", tag: "es-ES", searchConfig: "spanish", prefix: "/es" },
};

/** The languages whose texts sit beside the English ones (the *_sv columns, the Sv keys of the game data). */
const COLUMN_LOCALES: readonly Locale[] = [BASE_LOCALE, "sv"];

/** Every further language: its texts are rows of their own (wiki_translations, system_data_translations). */
export const TRANSLATED_LOCALES: readonly Locale[] = LOCALES.filter((locale) => !COLUMN_LOCALES.includes(locale));

/** The languages a reader picks between, each named in itself (the settings page and the public pages' menu). */
export const LOCALE_OPTIONS: readonly ({ id: Locale } & LocaleInfo)[] = LOCALES.map((id) => ({ id, ...LOCALE_INFO[id] }));

/** A language's name in the reader's: "Engelska" for English in Swedish. */
export function languageName(lang: Locale, reader: Locale): string {
  const { tag } = LOCALE_INFO[reader];
  const name = new Intl.DisplayNames([tag], { type: "language" }).of(lang) ?? LOCALE_INFO[lang].label;
  return name.charAt(0).toLocaleUpperCase(tag) + name.slice(1);
}
