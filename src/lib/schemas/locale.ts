import { z } from "zod";

/** The languages the app speaks, the one list. What differs between them is in lib/i18n/locales.ts. */
export const LOCALES = ["sv", "en", "es"] as const;
export const LocaleSchema = z.enum(LOCALES);
export type Locale = z.infer<typeof LocaleSchema>;
