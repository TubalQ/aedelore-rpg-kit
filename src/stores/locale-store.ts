import { create } from "zustand";
import { LocaleSchema, type Locale } from "@/lib/schemas/preferences";
import { readStored, removeStored, writeStored } from "@/lib/utils/safe-storage";
import { LOCALE_COOKIE, clearedLocaleCookie, localeCookie, parseLocale } from "@/lib/i18n/locale-cookie";

export type { Locale } from "@/lib/schemas/preferences";

interface LocaleState {
  locale: Locale;
  hydrated: boolean;
  /** Chosen in this browser (stored), not just the default. */
  chosenHere: boolean;
  setLocale: (locale: Locale) => void;
  /** Reads this browser's choice; without one, `fallback` (the language the server rendered). */
  hydrate: (fallback?: Locale) => void;
  /** Drops this browser's choice: the default language shows, nothing is chosen here. */
  forgetChoice: () => void;
}

// Signed in, the language follows the account.
// localStorage keeps a copy for the next page load and for visitors, and the
// cookie (locale-cookie.ts) tells the server, so it renders in that language.
const secure = (): boolean => location.protocol === "https:";

/** A cookie's value as this page sees it, or undefined. */
function cookieValue(name: string): string | undefined {
  const pair = document.cookie.split("; ").find((c) => c.startsWith(`${name}=`));
  return pair?.slice(name.length + 1);
}

export const useLocaleStore = create<LocaleState>((set) => ({
  // Engelska är default; ett annat språk väljs i inställningarna eller på de publika sidorna.
  locale: "en",
  hydrated: false,
  chosenHere: false,
  setLocale: (locale) => {
    writeStored("aedelore-locale", locale);
    document.cookie = localeCookie(locale, secure());
    document.documentElement.lang = locale;
    set({ locale, chosenHere: true });
  },
  hydrate: (fallback = "en") => {
    const stored = LocaleSchema.safeParse(readStored("aedelore-locale"));
    // The cookie is a choice too: one written without localStorage
    // (another tab's storage cleared, a cookie set before) is kept as one.
    const cookie = stored.success ? null : parseLocale(cookieValue(LOCALE_COOKIE));
    if (cookie) writeStored("aedelore-locale", cookie);
    const choice: Locale | null = stored.success ? stored.data : cookie;
    const locale: Locale = choice ?? fallback;
    // A choice stored before the cookie existed reaches the server from now on.
    if (stored.success) document.cookie = localeCookie(stored.data, secure());
    // <html lang> follows the chosen language, so screen readers pronounce it right.
    document.documentElement.lang = locale;
    set({ locale, hydrated: true, chosenHere: choice !== null });
  },
  forgetChoice: () => {
    removeStored("aedelore-locale");
    document.cookie = clearedLocaleCookie(secure());
    document.documentElement.lang = "en";
    set({ locale: "en", chosenHere: false });
  },
}));
