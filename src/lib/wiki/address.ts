import { cache } from "react";
import { getPageBySlug, getReaderBookBySlug, resolvePageAlias } from "@/lib/db/queries/wiki";

// The wiki's addresses, looked up once per request: the segment layouts check
// them before anything is streamed (a real 404, and a real 308 for an old
// address), and the metadata and the page read the same result.

export const loadWikiBook = cache((bookSlug: string) => getReaderBookBySlug(bookSlug));

export const loadWikiPage = cache((bookSlug: string, pageSlug: string) => getPageBySlug(bookSlug, pageSlug));

export type WikiPageRow = NonNullable<Awaited<ReturnType<typeof getPageBySlug>>>;

/** A live page at the address, the slug an old address moved to, or null (404). */
export type WikiAddress = { page: WikiPageRow } | { movedTo: string } | null;

export const resolveWikiAddress = cache(async (bookSlug: string, pageSlug: string): Promise<WikiAddress> => {
  const page = await loadWikiPage(bookSlug, pageSlug);
  if (page) return { page };
  const movedTo = await resolvePageAlias(bookSlug, pageSlug);
  return movedTo ? { movedTo } : null;
});

/** The wiki path of a page. */
export function wikiPagePath(bookSlug: string, pageSlug: string): string {
  return `/wiki/${encodeURIComponent(bookSlug)}/${encodeURIComponent(pageSlug)}`;
}
