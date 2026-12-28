import { createHash } from "node:crypto";
import type { Locale } from "@/lib/schemas/preferences";
import { BUNDLED_DICTIONARIES } from "@/lib/i18n/dictionaries";
import type { Dictionary, ServedDictionary } from "./dictionary-holder";
import { BASE_LOCALE } from "./locales";

// Server only: what the browser gets of the dictionaries, one language at a
// time (the root layout's Providers, and /api/i18n/<locale>).

function bundled(locale: Locale): Dictionary {
  const dictionary = BUNDLED_DICTIONARIES[locale];
  if (!dictionary) throw new Error(`No dictionary is bundled for "${locale}": add it to src/lib/i18n/dictionaries.ts`);
  return dictionary;
}

/** Names this release's dictionaries; it changes when any text does. */
const VERSION = createHash("sha256").update(JSON.stringify(BUNDLED_DICTIONARIES)).digest("hex").slice(0, 16);

/**
 * A language's dictionary for the browser: its own texts, and the English
 * ones of the keys it lacks, so that translate and textLocale answer in the
 * browser as they do on the server (the admin's overrides come apart, with
 * I18nOverridesProvider). Swedish and English are complete, so their base is
 * empty.
 */
export function clientDictionary(locale: Locale): ServedDictionary {
  const texts = bundled(locale);
  const base = locale === BASE_LOCALE ? {} : Object.fromEntries(Object.entries(bundled(BASE_LOCALE)).filter(([key]) => !Object.hasOwn(texts, key)));
  return { locale, version: VERSION, texts, base };
}
