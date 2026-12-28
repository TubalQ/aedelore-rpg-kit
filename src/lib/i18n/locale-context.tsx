"use client";

import { createContext, type ReactNode } from "react";
import type { Locale } from "@/lib/schemas/preferences";
import type { GameTexts } from "./game-texts";

/**
 * The language the server rendered the request in (the cookie). useT reads it
 * until the locale store has hydrated, so the server render and the first
 * browser render agree and Swedish labels do not flash English. Null without
 * a provider (tests): the store decides then.
 */
export const RequestLocaleContext = createContext<Locale | null>(null);

/**
 * On a public page, the language of its address (components/i18n/AddressLocale):
 * useT reads it before anything else. Null in the app, where the reader's
 * choice decides.
 */
export const AddressLocaleContext = createContext<Locale | null>(null);

/** The game data's texts the server last sent (SystemProvider). The functions that show them read the active system; this only tells useT that they changed. */
export const GameTextsContext = createContext<GameTexts | undefined>(undefined);

export function RequestLocaleProvider({ locale, children }: { locale: Locale; children: ReactNode }) {
  return <RequestLocaleContext.Provider value={locale}>{children}</RequestLocaleContext.Provider>;
}
