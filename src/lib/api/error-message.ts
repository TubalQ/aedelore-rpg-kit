import { ApiError, UNREADABLE_ERROR } from "@/lib/api/client";
import { isApiErrorCode, type ApiErrorParams } from "@/lib/api/error-codes";
import { BASE_LOCALE } from "@/lib/i18n/locales";
import { gameText } from "@/lib/i18n/game-terms";
import type { GameTextKind } from "@/lib/i18n/game-texts";
import type { Locale } from "@/lib/schemas/preferences";
import { translate, type TranslationKey } from "@/lib/i18n";
import { useLocaleStore } from "@/stores/locale-store";

/** The game's words an error names, with the kind they come from. Only an item that is a potion has a name per language. */
const GAME_PARAMS: Readonly<Record<string, GameTextKind>> = { potion: "potions", item: "potions", slot: "armor", field: "attributes", classes: "classes" };

/**
 * An error's params with the game's words in the reader's language. The API
 * sends such a word in English and in Swedish (`potion` and `potionSv`); every
 * further language is looked up by the English one, here in the browser.
 */
function readerParams(params: ApiErrorParams | undefined, locale: Locale): ApiErrorParams | undefined {
  if (!params || locale === BASE_LOCALE || locale === "sv") return params;
  return Object.fromEntries(
    Object.entries(params).map(([key, value]) => {
      const kind = Object.hasOwn(GAME_PARAMS, key) && Object.hasOwn(params, `${key}Sv`) ? GAME_PARAMS[key] : undefined;
      if (!kind || typeof value !== "string") return [key, value];
      const text = gameText(kind, locale);
      return [key, key === "classes" ? value.split(", ").map((c) => text(c)).join(", ") : text(value)];
    }),
  );
}

/**
 * User-facing text for a failed request, in the player's language: a coded
 * error (error-codes.ts) through its i18n key, else the API's own message
 * (the admin routes, which have no codes), else a translated fallback, also
 * for an answer that had no JSON body.
 */
export function errorMessage(error: unknown): string {
  const locale = useLocaleStore.getState().locale;
  if (error instanceof ApiError) {
    const { code, params, error: text } = error.data ?? {};
    if (isApiErrorCode(code)) return translate(`apiError.${code}` as TranslationKey, locale, readerParams(params, locale));
    // "Validation failed" says nothing; the first field error says what.
    const fieldErrors = (error.data?.details as { fieldErrors?: Record<string, string[] | undefined> } | undefined)?.fieldErrors;
    const first = fieldErrors && Object.entries(fieldErrors).find(([, v]) => v && v.length > 0);
    if (first) return `${first[0]}: ${first[1]![0]}`;
    if (text && text !== UNREADABLE_ERROR) return text;
  }
  return translate("error.requestFailed", locale);
}

/**
 * The line for a page or panel whose data did not load, in the player's
 * language: the page's own not-found text when the API answered 404, which
 * names what the page shows, else the load-error text with errorMessage in
 * its {error}.
 */
export function loadErrorMessage(error: unknown, failed: TranslationKey, notFound: TranslationKey): string {
  const locale = useLocaleStore.getState().locale;
  if (error instanceof ApiError && error.status === 404) return translate(notFound, locale);
  return translate(failed, locale, { error: errorMessage(error) });
}
