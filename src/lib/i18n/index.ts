import type { Locale } from "@/lib/schemas/preferences";
import type { TranslationKey } from "./sv";
import { BASE_LOCALE } from "./locales";
import { getUiOverride } from "./overrides";
import { dictionaryBase, dictionaryTexts, hasDictionary, servedLocale } from "./dictionary-holder";
export type { TranslationKey } from "./sv";
export { tAbility, tAttr, tSkill, tRace, tClass, tReligion, tBodyPart, tArmorWeight, tWeaponType, tBonus, tStatBonus, tRaisingBonuses } from "./game-terms";
export type { UiTextOverrides } from "./overrides";
// A client module: the server only ever passes it along (its hooks may not be
// imported by a server module, and translate is).
export { usePageLocale, useT } from "./use-t";

// The dictionaries come from dictionary-holder.ts: every language on the
// server, the ones the server sent in the browser. Swedish and English are
// complete by their types; another language may lack texts.

/**
 * A key's text and the language it is in. The fallback chain: the language
 * (admin DB override, then dictionary) → English as the site has it (the
 * same two; in the browser, the English texts the server sent with a
 * language that lacks some) → Swedish dictionary. A language the browser has
 * no dictionary for yet is read as the one the server sent last.
 */
function lookup(key: TranslationKey, wanted: Locale): { text: string; locale: Locale } | null {
  const locale = hasDictionary(wanted) ? wanted : (servedLocale() ?? wanted);
  const own = getUiOverride(locale, key) ?? dictionaryTexts(locale)?.[key];
  if (own !== undefined) return { text: own, locale };
  const english = getUiOverride(BASE_LOCALE, key) ?? dictionaryTexts(BASE_LOCALE)?.[key] ?? dictionaryBase(locale)?.[key];
  if (english !== undefined) return { text: english, locale: BASE_LOCALE };
  const swedish = dictionaryTexts("sv")?.[key];
  return swedish === undefined ? null : { text: swedish, locale: "sv" };
}

export function translate(key: TranslationKey, locale: Locale, vars?: Record<string, string | number>): string {
  let text = lookup(key, locale)?.text ?? key;
  if (vars) {
    for (const [k, v] of Object.entries(vars)) {
      // Every occurrence, and the value as is ("$&" in a name was expanded).
      text = text.replaceAll(`{${k}}`, () => String(v));
    }
  }
  return text;
}

/**
 * The language `translate(key, locale)` gives the text in: the reader's when
 * they have it, else the one it falls back to. For a word put into the text
 * (a language's name, a number) that must be in the same language as the
 * sentence around it.
 */
export function textLocale(key: TranslationKey, locale: Locale): Locale {
  return lookup(key, locale)?.locale ?? "sv";
}
