import type { Locale } from "@/lib/schemas/preferences";
import type { LandingConfig } from "@/systems/types";
import { raceWikiSlug } from "./landing";
import { landingTexts, readerText, type GameTexts } from "@/lib/i18n/game-texts";
import { BASE_LOCALE } from "@/lib/i18n/locales";
import { publicPath } from "@/lib/i18n/public-path";

/** A race card with the wiki page it links to, which follows the English name. */
export type RaceCard = LandingConfig["races"]["items"][number] & { readonly slug: string };
export type ShownLanding = Omit<LandingConfig, "races"> & { readonly races: Omit<LandingConfig["races"], "items"> & { readonly items: readonly RaceCard[] } };

/** Every link goes to the language's address, at any depth, and in Swedish a field with a filled-in "Sv" twin takes the twin's text. */
function inLanguage<T>(value: T, locale: Locale): T {
  if (Array.isArray(value)) return value.map((item) => inLanguage(item, locale)) as T;
  if (value === null || typeof value !== "object") return value;
  const entries = Object.entries(value);
  const twins = new Map(locale === "sv" ? entries.filter(([key]) => key.endsWith("Sv")) : []);
  return Object.fromEntries(
    entries.map(([key, own]) => {
      if (key === "href" && typeof own === "string") return [key, publicPath(own, locale)];
      const twin = twins.get(`${key}Sv`);
      return [key, typeof twin === "string" && twin.trim() !== "" ? twin : inLanguage(own, locale)];
    }),
  ) as T;
}

/** The landing's texts in the reader's language; a text without a version in it stays English. `texts` are the active system's, for a language the landing has no fields for. */
export function localizeLanding(landing: LandingConfig, locale: Locale, texts: GameTexts | undefined): ShownLanding {
  const linked: ShownLanding = {
    ...landing,
    races: { ...landing.races, items: landing.races.items.map((race) => ({ ...race, slug: raceWikiSlug(race.name) })) },
  };
  if (locale === BASE_LOCALE) return linked;
  const shown = inLanguage(linked, locale);
  return locale === "sv" ? shown : landingTexts(shown, readerText(texts?.landing, locale));
}
