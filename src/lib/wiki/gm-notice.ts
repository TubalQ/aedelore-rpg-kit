import { publicPath } from "@/lib/i18n/public-path";
import { LOCALES } from "@/lib/schemas/preferences";

// A book written for the game master (wiki_books.gm_only) shows a spoiler
// notice before its text. A reader who reads on past it is remembered for that
// book by this cookie: its path is the book's address, so it is sent for that
// book's pages only, and it has no expiry, so it lasts the browser session.
// The browser sets it (GmNotice); the server reads it to open the next page.

export const GM_NOTICE_COOKIE = "wiki-gm-notice";
export const GM_NOTICE_READ_ON = "read-on";

/** The address the cookie of a book holds for: the book and its pages. */
export function gmNoticeCookiePath(bookSlug: string): string {
  return `/wiki/${encodeURIComponent(bookSlug)}`;
}

/** The cookies that remember reading on in a book, one per language's address, as document.cookie takes them. */
export function gmNoticeCookies(bookSlug: string, secure: boolean): string[] {
  return LOCALES.map((locale) => `${GM_NOTICE_COOKIE}=${GM_NOTICE_READ_ON}; Path=${publicPath(gmNoticeCookiePath(bookSlug), locale)}; SameSite=Lax${secure ? "; Secure" : ""}`);
}
