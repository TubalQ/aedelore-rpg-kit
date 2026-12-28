import type { Locale } from "@/lib/schemas/preferences";
import { localizeBook, localizePage, type Translatable } from "./localize";

// What a search engine or a link preview says about a wiki page or book. An
// empty object leaves the root layout's description in place.

type Description = { description?: string };
type BookRow = Translatable & { title: string; description: string | null; descriptionSv: string | null };
type PageRow = Translatable & { title: string; summary: string | null; summarySv: string | null };

const describe = (text: string | null): Description => (text?.trim() ? { description: text.trim() } : {});

export function wikiBookDescription(book: BookRow, locale: Locale): Description {
  return describe(localizeBook(book, locale).description);
}

/**
 * The page's summary in the language the page is shown in. A page of a book
 * written for the game master gets the book's description: the site keeps its
 * text behind the spoiler notice, and a search result would show it to players.
 */
export function wikiPageDescription(page: PageRow, book: BookRow & { gmOnly: boolean }, locale: Locale): Description {
  const own = book.gmOnly ? {} : describe(localizePage(page, locale).summary);
  return own.description ? own : wikiBookDescription(book, locale);
}
