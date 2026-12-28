import type { Locale } from "@/lib/schemas/preferences";
import type { Dictionary } from "./dictionary-holder";

// What the browser gets for "@/lib/i18n/dictionaries" (turbopack.resolveAlias
// in next.config.ts): no dictionary at all. Each comes from the server, the
// reader's with the page and any other on request (dictionary-holder.ts).
export const BUNDLED_DICTIONARIES: Partial<Record<Locale, Dictionary>> = {};
