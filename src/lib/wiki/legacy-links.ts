/**
 * Wiki pages written for v1 link with href="/wiki#book/page", which v2 serves
 * at /wiki/book/page; they all landed on the wiki index. Some lack the leading
 * slash, href="wiki#book/page": the browser reads those relative to the page, as
 * /wiki/<book>/wiki, which does not exist. The slugs are the same, so both get
 * the absolute v2 address (a link to a whole book, "/wiki#book", becomes
 * "/wiki/book"). The stored pages were rewritten by the data migration
 * <nr>_wiki_v1_links; the page is still rewritten when it is
 * rendered, for content saved or pasted in the v1 form since, and the editor
 * turns a typed link into the v2 form (wikiLinkHref). A v1 address from
 * outside (a bookmark or a shared link, https://aedelore.nu/wiki#book/page)
 * reaches the wiki index with the hash, which never reaches the server; the
 * index sends it on (legacyWikiPathFromHash, LegacyHashRedirect).
 */
const LEGACY_PATH = "([a-z0-9-]+(?:\\/[a-z0-9-]+)?)";
const LEGACY_WIKI_HREF = new RegExp(`href=(["'])\\/?wiki#${LEGACY_PATH}\\1`, "gi");
const LEGACY_WIKI_URL = new RegExp(`^\\/?wiki#${LEGACY_PATH}$`, "i");

export function rewriteLegacyWikiLinks(html: string): string {
  return html.replace(LEGACY_WIKI_HREF, (_m, quote: string, path: string) => `href=${quote}/wiki/${path}${quote}`);
}

/**
 * The href a link typed in the wiki editor gets: a v1 wiki link ("/wiki#b/p"
 * or "wiki#b/p") becomes "/wiki/b/p", and an address on this site loses its
 * origin, so a link copied from the address bar keeps working on another host
 * (a test copy of the site, say). Anything else stays as typed.
 */
export function wikiLinkHref(url: string, origin: string): string {
  let href = url.trim();
  if (href.startsWith(`${origin}/`)) href = href.slice(origin.length);
  const legacy = LEGACY_WIKI_URL.exec(href);
  return legacy ? `/wiki/${legacy[1]}` : href;
}

const LEGACY_HASH = /^#([a-z0-9-]+)(?:\/([a-z0-9-]+))?$/i;

/**
 * Where a v1 wiki address lands in v2: the hash "#book/page" or "#book" of
 * /wiki, when the book is one of the wiki's books (so an ordinary anchor on
 * the index is left alone). A page in a book v2 does not have (a book renamed
 * since v1, such as the sessions that became the ready-to-play adventures)
 * goes to the wiki search for the page's name, which finds it wherever it is
 * now. Null when the hash is no v1 address.
 */
export function legacyWikiPathFromHash(hash: string, bookSlugs: readonly string[]): string | null {
  const m = LEGACY_HASH.exec(hash);
  if (!m) return null;
  const book = m[1].toLowerCase();
  const page = m[2]?.toLowerCase();
  if (!bookSlugs.includes(book)) return page ? `/wiki/search?q=${encodeURIComponent(page.replaceAll("-", " "))}` : null;
  return page ? `/wiki/${book}/${page}` : `/wiki/${book}`;
}
