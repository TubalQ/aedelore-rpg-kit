import { z } from "zod";
import type { ThemeMode } from "@/lib/domain/themes";
import { PaletteIdSchema } from "./system-data";

// ---------------------------------------------------------------------------
// What the account remembers about how the app looks:
// the palette, the palette the light/dark toggle lands on in each mode, and
// the language follow the account, on every device. Stored in
// users.preferences (jsonb). localStorage keeps a copy only to paint the right
// palette before the account has been read, and for visitors who are not
// signed in.
// ---------------------------------------------------------------------------

// The languages live in ./locale (system-data.ts reads them too, and this file reads system-data.ts).
import { LocaleSchema } from "./locale";
export { LOCALES, LocaleSchema, type Locale } from "./locale";

/** Every preference the account keeps, in one list. */
export const PREFERENCE_KEYS = ["theme", "themeLight", "themeDark", "locale"] as const;
export type PreferenceKey = (typeof PREFERENCE_KEYS)[number];

/** The preference that remembers the palette of each light/dark mode. */
export const THEME_MODE_KEY = { light: "themeLight", dark: "themeDark" } as const satisfies Record<ThemeMode, PreferenceKey>;

// A palette id is PaletteIdSchema, the same schema that keys system_data's
// palettes; the route checks that it names a live palette. Whether a palette
// is light or dark follows from its colours, which /system-admin can change,
// so themeLight and themeDark are checked for their mode where they are used.

/**
 * Read schema, tolerant: a stored value of the wrong kind reads as unset, and
 * a row that is not an object reads as no preferences at all, so one bad value
 * never breaks the read.
 */
export const UserPreferencesSchema = z
  .object({
    theme: PaletteIdSchema.optional().catch(undefined),
    themeLight: PaletteIdSchema.optional().catch(undefined),
    themeDark: PaletteIdSchema.optional().catch(undefined),
    locale: LocaleSchema.optional().catch(undefined),
  })
  .catch({});
export type UserPreferences = z.infer<typeof UserPreferencesSchema>;

/** Write schema, strict: only known keys, at least one of them. */
export const UpdateUserPreferencesSchema = z
  .object({
    theme: PaletteIdSchema.optional(),
    themeLight: PaletteIdSchema.optional(),
    themeDark: PaletteIdSchema.optional(),
    locale: LocaleSchema.optional(),
  })
  .strict()
  .refine((p) => PREFERENCE_KEYS.some((key) => p[key] !== undefined), { message: "Nothing to save" });
export type UpdateUserPreferencesInput = z.infer<typeof UpdateUserPreferencesSchema>;

/** The stored preferences as the app reads them, without unset keys. */
export function readPreferences(stored: unknown): UserPreferences {
  const parsed = UserPreferencesSchema.parse(stored);
  const out: UserPreferences = {};
  if (parsed.theme !== undefined) out.theme = parsed.theme;
  if (parsed.themeLight !== undefined) out.themeLight = parsed.themeLight;
  if (parsed.themeDark !== undefined) out.themeDark = parsed.themeDark;
  if (parsed.locale !== undefined) out.locale = parsed.locale;
  return out;
}
