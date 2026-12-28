import type { Locale } from "@/lib/schemas/preferences";
import type { Dictionary } from "./dictionary-holder";
import { sv } from "./sv";
import { en } from "./en";
import { es } from "./es";

// Every language's dictionary, and the one place a language's dictionary is
// listed. The server, the server render and the tests get them all from here.
// The browser gets dictionaries.browser.ts instead (turbopack.resolveAlias in
// next.config.ts), so no dictionary is in its bundle: it gets its reader's
// dictionary from the root layout (Providers) and loads another from
// /api/i18n/<locale> (dictionary-holder.ts). Always import this module as
// "@/lib/i18n/dictionaries", the path the alias names.
const ALL = { sv, en, es } satisfies Record<Locale, Dictionary>;

export const BUNDLED_DICTIONARIES: Partial<Record<Locale, Dictionary>> = ALL;
