import { ApiClient } from "./client.js";
import type { WikiTextLang } from "../tools/wiki-text.js";

export async function listBooks(client: ApiClient) {
  return client.request<unknown[]>("/api/wiki", null);
}

export async function searchWiki(
  client: ApiClient,
  query: string,
  options?: { bookId?: number; tag?: string; limit?: number; lang?: WikiTextLang },
) {
  const params = new URLSearchParams({ q: query });
  if (options?.bookId !== undefined) {
    params.set("bookId", String(options.bookId));
  }
  if (options?.tag) {
    params.set("tag", options.tag);
  }
  if (options?.limit !== undefined) {
    params.set("limit", String(options.limit));
  }
  // The search covers English and Swedish always, a further language only when it is asked for.
  if (options?.lang && options.lang !== "en") {
    params.set("lang", options.lang);
  }
  return client.request<unknown[]>(`/api/wiki/search?${params.toString()}`, null);
}

export async function getTags(client: ApiClient) {
  return client.request<unknown[]>("/api/wiki/tags", null);
}

// En sidas fulla innehåll via id (publik endpoint). Sök returnerar bara metadata; detta hydrerar.
export async function getPage(client: ApiClient, id: number, lang?: WikiTextLang) {
  const q = lang && lang !== "en" ? `?lang=${lang}` : "";
  return client.request<Record<string, unknown>>(`/api/wiki/pages/${id}${q}`, null);
}

// En bok som träd (kapitel + sidor). full=true → sidorna inkluderar brödtext.
export async function getBook(client: ApiClient, slug: string, full = false, lang?: WikiTextLang) {
  const params = new URLSearchParams({ ...(full ? { full: "1" } : {}), ...(lang && lang !== "en" ? { lang } : {}) });
  const q = params.size > 0 ? `?${params.toString()}` : "";
  return client.request<Record<string, unknown>>(
    `/api/wiki/books/${encodeURIComponent(slug)}${q}`,
    null,
  );
}

// En specifik sida (med content) via bok-slug + sid-slug. `lang` asks for
// the page's version in that language; the answer's `lang` says which one came (a page
// without one comes in English). English unless asked.
export async function getPageBySlug(
  client: ApiClient,
  bookSlug: string,
  pageSlug: string,
  lang?: WikiTextLang,
) {
  const q = lang && lang !== "en" ? `?lang=${lang}` : "";
  return client.request<Record<string, unknown>>(
    `/api/wiki/books/${encodeURIComponent(bookSlug)}/pages/${encodeURIComponent(pageSlug)}${q}`,
    null,
  );
}
