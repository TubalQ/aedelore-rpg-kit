import { stripSpoilerContent } from "@/lib/wiki/spoilers";
import { sessionAuth } from "@/lib/auth/api-auth";
import { WIKI_LOCALIZED } from "@/lib/schemas/wiki";

// The public wiki API (/api/wiki, no login required) must show exactly what the
// public wiki pages show: GM spoiler blocks are emptied and author notes are
// hidden unless the caller is an admin. Only a browser session can be one: an
// MCP bearer token is never admin, so it is not even looked at here.

export async function viewerCanSeeGmContent(): Promise<boolean> {
  const session = await sessionAuth();
  return session?.user?.isAdmin === true;
}

// Stripping spoilers parses the page (jsdom), 0.5-0.8 s of CPU for a full
// book on an endpoint anyone may call 300 times a minute. The result is kept
// per page version and language (id + lang + updatedAt), so an edit gets a
// fresh entry by itself (a translation's own time counts too, localizeRow) and
// the texts of two languages never share one.
const STRIPPED_MAX = 2000;
const stripped = new Map<string, string>();

function strippedContent(entry: Record<string, unknown>, content: string): string {
  const version = entry.updatedAt instanceof Date ? entry.updatedAt.getTime() : String(entry.updatedAt ?? "");
  const lang = typeof entry.lang === "string" ? entry.lang : "en";
  const key = entry.id !== undefined && version !== "" ? `${String(entry.id)}:${lang}:${version}` : null;
  if (key) {
    const hit = stripped.get(key);
    if (hit !== undefined) return hit;
  }
  const out = stripSpoilerContent(content);
  if (key) {
    if (stripped.size >= STRIPPED_MAX) stripped.delete(stripped.keys().next().value as string);
    stripped.set(key, out);
  }
  return out;
}

// Every key a wiki row can have that holds another language. The routes localize first
// (lib/wiki/localize.ts), so none is left; deleting them here as well means a
// route that forgets to localize serves English, never every language, to an
// admin too.
const OTHER_LANGUAGES = [...[...new Set(Object.values(WIKI_LOCALIZED).flat())].map((k) => `${k}Sv`), "translations"];

export function toPublicWiki<T extends object>(entry: T, canSeeGm: boolean): T {
  const out: Record<string, unknown> = Object.fromEntries(Object.entries(entry));
  for (const key of OTHER_LANGUAGES) delete out[key];
  if (canSeeGm) return out as T;
  delete out.authorNote;
  if (typeof out.content === "string") out.content = strippedContent(out, out.content);
  return out as T;
}
