const FALLBACK = "/dashboard";

/** Characters a browser drops from a URL (tab, newline, CR) or reads as "/" (backslash), and the other control characters. */
const UNSAFE = /[\u0000-\u001f\u007f\\]/;

/** Stand-in origin to resolve the path against: only a value that keeps it is a path on this site. */
const BASE = "http://callback.invalid";

/**
 * Where to go after sign-in: a path on this site only, never another
 * origin. The value is parsed as the browser would, not checked by its
 * prefix: "//evil.example", "/\evil.example" and "/<tab>/evil.example" all
 * lead to another host. A value with a control character or a backslash is
 * refused whole; any other is resolved against a stand-in origin and kept
 * only if the origin stays, as its path, query and fragment. Resolving
 * collapses dot segments, so "/.//evil.example" comes out as
 * "//evil.example": a resolved path that starts with two slashes is refused
 * too, since the browser reads it as another host.
 */
export function safeCallback(raw: string | undefined): string {
  if (!raw || !raw.startsWith("/") || UNSAFE.test(raw)) return FALLBACK;
  let url: URL;
  try {
    url = new URL(raw, BASE);
  } catch {
    return FALLBACK;
  }
  if (url.origin !== BASE || url.pathname.startsWith("//")) return FALLBACK;
  return `${url.pathname}${url.search}${url.hash}`;
}
