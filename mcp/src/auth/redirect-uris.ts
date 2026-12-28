// Where the OAuth proxy may send a finished sign-in, with its code.
// Only the exact callback URLs of the AI clients: a host alone let any page on
// claude.ai or chatgpt.com receive the code.
//
// The setting ALLOWED_REDIRECT_HOSTS lists them, comma separated. An entry
// ending in "/*" takes exactly one more path segment of letters, digits, "_"
// and "-": ChatGPT's callback per connector, chatgpt.com/connector/oauth/{id}.
// A bare host, the setting's old form, is read as that client's callbacks
// below (with a warning at start); any other bare host is refused at start.

/** The callbacks of the clients the setting used to name by host only. */
export const KNOWN_CALLBACKS: Readonly<Record<string, readonly string[]>> = {
  // The one in Anthropic's connector docs.
  "claude.ai": ["https://claude.ai/api/mcp/auth_callback"],
  // OpenAI's Apps SDK docs: the stable one for a server with RFC 9207 issuer
  // identification, otherwise one per connector (this server has no RFC 9207).
  "chatgpt.com": ["https://chatgpt.com/connector_platform_oauth_redirect", "https://chatgpt.com/connector/oauth/*"],
};

/** The setting's value when the env does not set it. */
export const DEFAULT_REDIRECT_SETTING = Object.values(KNOWN_CALLBACKS).flat().join(",");

const WILDCARD = "/*";
const SEGMENT = /^[A-Za-z0-9_-]{1,128}$/;
const BARE_HOST = /^[a-z0-9.-]+$/i;
const LOOPBACK = new Set(["localhost", "127.0.0.1", "[::1]"]);

export interface RedirectSetting {
  /** Exact callback URLs, or a prefix ending in "/*" for one segment. */
  uris: string[];
  /** Bare hosts read as their known callbacks: the env should list the URLs. */
  legacyHosts: string[];
}

export type RedirectSettingResult = { ok: true; value: RedirectSetting } | { ok: false; error: string };

/** Why an entry cannot be a callback URL, or null when it can. */
function entryProblem(entry: string): string | null {
  const base = entry.endsWith(WILDCARD) ? entry.slice(0, -1) : entry;
  let url: URL;
  try {
    url = new URL(base);
  } catch {
    return `"${entry}" is neither a URL nor a known client host (${Object.keys(KNOWN_CALLBACKS).join(", ")})`;
  }
  if (url.protocol !== "https:" && !(url.protocol === "http:" && LOOPBACK.has(url.hostname))) {
    return `"${entry}" must use https (http only on localhost)`;
  }
  if (url.hash || url.username || url.password) return `"${entry}" must have no fragment and no user info`;
  if (entry.endsWith(WILDCARD) && url.search) return `"${entry}" cannot have a query before /*`;
  // Compared as strings with what the client sends, so write it the way a URL is normalised.
  if (url.href !== base) return `"${entry}" should be written as "${url.href}${entry.endsWith(WILDCARD) ? "*" : ""}"`;
  return null;
}

/** Reads ALLOWED_REDIRECT_HOSTS: exact callback URLs, or the old bare hosts. */
export function parseRedirectSetting(raw: string): RedirectSettingResult {
  const uris: string[] = [];
  const legacyHosts: string[] = [];
  for (const entry of raw.split(",").map((e) => e.trim()).filter(Boolean)) {
    const host = entry.toLowerCase();
    const known = BARE_HOST.test(entry) && Object.hasOwn(KNOWN_CALLBACKS, host) ? KNOWN_CALLBACKS[host] : undefined;
    if (known) {
      legacyHosts.push(host);
      uris.push(...known);
      continue;
    }
    const problem = entryProblem(entry);
    if (problem) return { ok: false, error: problem };
    uris.push(entry);
  }
  if (uris.length === 0) return { ok: false, error: "lists no callback URL" };
  return { ok: true, value: { uris: [...new Set(uris)], legacyHosts } };
}

/** Whether a client's redirect_uri is on the list, compared as the exact string. */
export function isAllowedRedirect(uri: string, allowed: readonly string[]): boolean {
  return allowed.some((entry) => {
    if (!entry.endsWith(WILDCARD)) return uri === entry;
    const prefix = entry.slice(0, -1);
    return uri.startsWith(prefix) && SEGMENT.test(uri.slice(prefix.length));
  });
}
