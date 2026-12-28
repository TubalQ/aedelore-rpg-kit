import { sv, type TranslationKey } from "./sv";

/** All translation keys (for the admin UI-text editor and override validation). Server only: it holds the Swedish dictionary. */
export const TRANSLATION_KEYS: readonly TranslationKey[] = Object.keys(sv) as TranslationKey[];
