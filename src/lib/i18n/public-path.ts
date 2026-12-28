import { LOCALES, type Locale } from "@/lib/schemas/preferences";
import { BASE_LOCALE, LOCALE_INFO } from "./locales";

// The public pages have one address per language: the English one
// as it always was (/wiki/bestiary) and every other under its language's
// prefix (/sv/wiki/bestiary, /es/wiki/bestiary), with the same English slugs.
// On these pages the address decides the language, so a search engine, which
// keeps no cookies, finds them all. src/proxy.ts serves a prefixed address from
// the same page as the English one. Every other page (the app, the sign-in)
// has one address and follows the reader's choice.

function isLocalized(path: string): boolean {
  return path === "/" || path === "/privacy" || path === "/book" || path === "/wiki" || path.startsWith("/wiki/");
}

/** The language and the English path of a public page's address, or null for any other address. */
export function readPublicPath(pathname: string): { locale: Locale; path: string } | null {
  for (const locale of LOCALES) {
    const { prefix } = LOCALE_INFO[locale];
    if (!prefix) continue;
    if (pathname === prefix) return { locale, path: "/" };
    if (pathname.startsWith(`${prefix}/`)) {
      const path = pathname.slice(prefix.length);
      return path !== "/" && isLocalized(path) ? { locale, path } : null;
    }
  }
  return isLocalized(pathname) ? { locale: BASE_LOCALE, path: pathname } : null;
}

/** A link in `locale`: a public page's English href becomes that language's, query and hash kept; any other href stays. */
export function publicPath(href: string, locale: Locale): string {
  const { prefix } = LOCALE_INFO[locale];
  if (!prefix) return href;
  const end = href.search(/[?#]/);
  const path = end === -1 ? href : href.slice(0, end);
  if (!isLocalized(path)) return href;
  return `${prefix}${path === "/" ? "" : path}${end === -1 ? "" : href.slice(end)}`;
}

const WIKI_HREF = /href=(["'])(\/wiki(?:[/?#][^"']*)?)\1/g;

/** The links to the wiki in a page's HTML, in `locale`. The stored text keeps the English addresses. */
export function localizeWikiLinks(html: string, locale: Locale): string {
  return html.replace(WIKI_HREF, (_m, quote: string, href: string) => `href=${quote}${publicPath(href, locale)}${quote}`);
}
