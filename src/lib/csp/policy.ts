// Content-Security-Policy for the app's pages.
//
// src/proxy.ts makes a fresh nonce per request, builds the policy here and puts
// it on both the request (Next reads the nonce from it while rendering and adds
// it to its own scripts) and the response. Every page is already rendered per
// request (the root layout is force-dynamic), so the nonce costs no static
// pages.
//
// CSP_MODE picks how the browser treats the policy:
//   report   Content-Security-Policy-Report-Only: nothing is blocked, every
//            violation is posted to /api/csp-report (the default, so a new
//            environment starts by reporting).
//   enforce  Content-Security-Policy: violations are blocked and reported.
//   off      no policy from the app at all.

export const CSP_MODES = ["report", "enforce", "off"] as const;
export type CspMode = (typeof CSP_MODES)[number];
export const DEFAULT_CSP_MODE: CspMode = "report";

/** The route the browser posts violation reports to. */
export const CSP_REPORT_PATH = "/api/csp-report";

/** The request header the root layout reads the nonce from. */
export const NONCE_HEADER = "x-nonce";

export const CSP_HEADER = "content-security-policy";
export const CSP_REPORT_ONLY_HEADER = "content-security-policy-report-only";

/**
 * The headers for a file the app serves as it is, never as a page: uploads
 * through /api/media and the generated avatar SVGs. Opened on its own,
 * such a file is a document on the app's origin; the sandbox gives it an
 * opaque origin with no scripts, so an SVG or HTML file that reached the
 * uploads tree some other way (a restore, a copy) cannot act with the
 * viewer's session. Inline styles stay allowed because the avatar SVGs use
 * them. Always enforced, whatever CSP_MODE is: nothing here needs reporting.
 * Cross-Origin-Resource-Policy same-site lets the app and its subdomains
 * (a test copy of the site, say) show the files, and keeps a page on another site from embedding
 * a player's portrait or a wiki image.
 */
export const MEDIA_HEADERS: Readonly<Record<string, string>> = {
  [CSP_HEADER]: "default-src 'none'; img-src data:; style-src 'unsafe-inline'; sandbox",
  "x-content-type-options": "nosniff",
  "cross-origin-resource-policy": "same-site",
};

/**
 * CSP_MODE from the environment. Unset or empty is the default; an unknown
 * value is reported and treated as the default, so a typo never turns the
 * policy off.
 */
export function parseCspMode(raw: string | undefined): { mode: CspMode; invalid: boolean } {
  const value = (raw ?? "").trim().toLowerCase();
  if (value === "") return { mode: DEFAULT_CSP_MODE, invalid: false };
  const known = CSP_MODES.find((m) => m === value);
  return known ? { mode: known, invalid: false } : { mode: DEFAULT_CSP_MODE, invalid: true };
}

/** The header that carries the policy in this mode, or null when it is off. */
export function cspHeaderName(mode: CspMode): string | null {
  if (mode === "enforce") return CSP_HEADER;
  if (mode === "report") return CSP_REPORT_ONLY_HEADER;
  return null;
}

/** A nonce of 128 random bits, base64 (the form CSP expects). */
export function createNonce(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return btoa(String.fromCharCode(...bytes));
}

/**
 * The origin of the Keycloak issuer (AUTH_KEYCLOAK_ISSUER), or null when it is
 * unset or not an http(s) URL. Sign-in leaves the app for this origin.
 */
export function issuerOrigin(issuer: string | undefined): string | null {
  if (!issuer) return null;
  try {
    const url = new URL(issuer);
    return url.protocol === "https:" || url.protocol === "http:" ? url.origin : null;
  } catch {
    return null;
  }
}

export interface CspOptions {
  nonce: string;
  /** Origin of the OIDC provider, allowed as a form target (sign-in redirect). */
  authOrigin: string | null;
  /** next dev: React needs eval for its debugging aids there, never in production. */
  dev: boolean;
}

/**
 * The policy, one directive per entry, joined with "; ".
 *
 * - script-src: the nonce plus 'strict-dynamic', so only scripts with this
 *   request's nonce run, and the scripts they load in turn (Next's chunks,
 *   next/script such as /stats.js). Browsers with 'strict-dynamic' ignore
 *   'self'; it stays for older ones. No 'unsafe-eval' outside `next dev`:
 *   zod would use eval for its object schemas, and src/instrumentation-client.ts
 *   switches that off in the browser.
 * - style-src 'unsafe-inline': style attributes cannot carry a nonce, and the
 *   app needs them: the root <html> gets its accent and font variables as a
 *   style attribute from the server, React style props render as attributes,
 *   and the wiki's own HTML (timelines, tables) is full of inline styles that
 *   DOMPurify keeps. A nonce in style-src would also switch 'unsafe-inline'
 *   off for <style> elements. Injected CSS cannot run code; the script policy
 *   carries the XSS protection.
 * - img-src: avatars come from /api/avatar (DiceBear rendered locally) and
 *   uploads from /uploads and /api/media, all 'self'; data: and blob: cover
 *   data URIs in CSS and the wiki, and local object URLs.
 * - connect-src 'self': fetch, the live stream (EventSource) and the optional
 *   Umami analytics. Umami is first-party: /stats.js and its /api/send go to
 *   the app's own host, and the reverse proxy forwards them to an Umami the
 *   operator runs, so analytics on or off needs no other origin.
 * - form-action: 'self' plus the OIDC provider, since the sign-in redirect
 *   chain ends on its login page.
 */
export function buildCsp({ nonce, authOrigin, dev }: CspOptions): string {
  const scriptSrc = ["'self'", `'nonce-${nonce}'`, "'strict-dynamic'"];
  if (dev) scriptSrc.push("'unsafe-eval'");
  const formAction = ["'self'"];
  if (authOrigin) formAction.push(authOrigin);

  const directives: [string, string[]][] = [
    ["default-src", ["'self'"]],
    ["script-src", scriptSrc],
    ["style-src", ["'self'", "'unsafe-inline'"]],
    ["img-src", ["'self'", "data:", "blob:"]],
    ["font-src", ["'self'"]],
    ["connect-src", ["'self'"]],
    ["frame-ancestors", ["'none'"]],
    ["base-uri", ["'self'"]],
    ["form-action", formAction],
    ["object-src", ["'none'"]],
    ["report-uri", [CSP_REPORT_PATH]],
  ];
  return directives.map(([name, values]) => `${name} ${values.join(" ")}`).join("; ");
}
