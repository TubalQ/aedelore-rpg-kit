import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { decode } from "next-auth/jwt";
import { CSP_HEADER, CSP_REPORT_ONLY_HEADER, CSP_REPORT_PATH, NONCE_HEADER, buildCsp, createNonce, cspHeaderName, issuerOrigin, parseCspMode, type CspMode } from "@/lib/csp/policy";
import { apiErrorBody } from "@/lib/api/error-codes";
import { bearerRouteAllowed } from "@/lib/auth/bearer-routes";
import { ADDRESS_LOCALE_HEADER, LOCALE_COOKIE, VISIT_LOCALE_COOKIE, parseLocale } from "@/lib/i18n/locale-cookie";
import { BASE_LOCALE } from "@/lib/i18n/locales";
import { publicPath, readPublicPath } from "@/lib/i18n/public-path";

const publicPaths = ["/", "/login", "/register", "/wiki", "/privacy", "/book", "/account-deleted", "/.well-known/security.txt", "/robots.txt", "/sitemap.xml", "/api/auth", "/api/errors", "/api/health", "/api/wiki", "/api/avatar", "/api/media", "/api/book", "/api/i18n", "/api/game-data", "/api/contracts", CSP_REPORT_PATH];

function isPublic(pathname: string): boolean {
  return publicPaths.some((p) =>
    pathname === p || pathname.startsWith(p + "/")
  );
}

// In-memory rate limiter (resets on server restart, per-worker), 300 a minute
// per bucket (rateLimitKey below).
const rateLimitMap = new Map<string, { count: number; resetAt: number }>();
const RATE_LIMIT = 300;
const RATE_WINDOW = 60 * 1000;

function isRateLimited(ip: string): boolean {
  const now = Date.now();
  const entry = rateLimitMap.get(ip);

  if (!entry || now > entry.resetAt) {
    rateLimitMap.set(ip, { count: 1, resetAt: now + RATE_WINDOW });
    return false;
  }

  entry.count++;
  return entry.count > RATE_LIMIT;
}

// Clean up stale entries periodically
setInterval(() => {
  const now = Date.now();
  for (const [ip, entry] of rateLimitMap) {
    if (now > entry.resetAt) rateLimitMap.delete(ip);
  }
}, 60 * 1000);

/** Auth.js's session cookie names (the first on https). A cookie over 4 kB is split into name.0, name.1, ... */
const SESSION_COOKIES = ["__Secure-authjs.session-token", "authjs.session-token"] as const;

function hasSessionCookie(req: NextRequest): boolean {
  return SESSION_COOKIES.some((name) => req.cookies.has(name) || req.cookies.has(`${name}.0`));
}

/** The session cookie's name and whole value, joined from its chunks. */
function sessionCookie(req: NextRequest): { name: string; value: string } | null {
  for (const name of SESSION_COOKIES) {
    const whole = req.cookies.get(name)?.value;
    if (whole) return { name, value: whole };
    const chunks: string[] = [];
    for (let i = 0; req.cookies.has(`${name}.${i}`); i++) chunks.push(req.cookies.get(`${name}.${i}`)?.value ?? "");
    if (chunks.length > 0) return { name, value: chunks.join("") };
  }
  return null;
}

/** The secrets Auth.js encrypts the session with, found the way next-auth and @auth/core find them. */
function sessionSecrets(): string[] {
  const single = process.env.AUTH_SECRET ?? process.env.NEXTAUTH_SECRET;
  if (single) return [single];
  return [3, 2, 1].map((i) => process.env[`AUTH_SECRET_${i}`]).filter((s): s is string => Boolean(s));
}

/**
 * The signed-in user of a request with a session cookie, or null. Only the
 * app can make a cookie that decodes (it is encrypted with AUTH_SECRET), so
 * nobody can claim another user's bucket. A cookie that is expired, garbled
 * or made with an old secret is no session here.
 */
async function sessionUserId(req: NextRequest): Promise<string | null> {
  const cookie = sessionCookie(req);
  const secret = sessionSecrets();
  if (!cookie || secret.length === 0) return null;
  try {
    const token = await decode({ token: cookie.value, secret, salt: cookie.name });
    const id = token?.id ?? token?.sub;
    return typeof id === "string" && id !== "" ? id : null;
  } catch {
    return null; // the request is counted against its IP, as a visitor's is
  }
}

/**
 * The bucket a request counts against. A signed-in browser has one bucket per
 * user: a group at one table behind one router, or strangers behind
 * the same carrier NAT, shared one bucket per IP and met 429s mid-session. The
 * user is read from the cookie's content, never from the cookie string, which
 * Auth.js encrypts anew on every session read. Requests without a session go
 * through the reverse proxy with x-real-ip and are limited per IP; the proxy's
 * own per-IP limit stays the outer floor for everyone. The MCP server calls the app
 * directly on the loopback without x-real-ip, so every MCP user shared one
 * "unknown" bucket; those get one bucket per bearer token (that is, per
 * user). An outside client cannot dodge the IP limit by rotating tokens,
 * because its requests always come through the reverse proxy with x-real-ip.
 */
async function rateLimitKey(req: NextRequest): Promise<string> {
  const userId = await sessionUserId(req);
  if (userId) return `user:${userId}`;
  const ip = req.headers.get("x-real-ip");
  if (ip) return ip;
  const auth = req.headers.get("authorization");
  if (auth?.startsWith("Bearer ")) return `bearer:${createHash("sha256").update(auth.slice(7)).digest("hex").slice(0, 32)}`;
  return req.headers.get("x-forwarded-for") ?? "unknown";
}

// Content-Security-Policy (src/lib/csp/policy.ts). Read once per process:
// CSP_MODE and AUTH_KEYCLOAK_ISSUER only change with a restart.
interface CspSettings { mode: CspMode; authOrigin: string | null }
let cspSettings: CspSettings | null = null;

function cspConfig(): CspSettings {
  if (cspSettings) return cspSettings;
  const { mode, invalid } = parseCspMode(process.env.CSP_MODE);
  if (invalid) console.warn(`[csp] unknown CSP_MODE, using "${mode}" (report, enforce or off)`);
  const issuer = process.env.AUTH_KEYCLOAK_ISSUER;
  const authOrigin = issuerOrigin(issuer);
  if (issuer && !authOrigin) console.warn("[csp] AUTH_KEYCLOAK_ISSUER is not a URL; form-action allows only the app itself");
  cspSettings = { mode, authOrigin };
  return cspSettings;
}

type PublicAddress = NonNullable<ReturnType<typeof readPublicPath>>;

/**
 * Lets a request through, a page with this request's policy. Next reads the
 * nonce from the policy on the request and puts it on its own scripts; the
 * root layout reads it from x-nonce for the theme script and /stats.js. API
 * responses are JSON and get no policy. A public page gets its address's
 * language in a header, and an address in another language than English is
 * served by the English one's page (src/lib/i18n/public-path.ts).
 */
function nextWithCsp(req: NextRequest, address: PublicAddress | null = null): NextResponse {
  const { mode, authOrigin } = cspConfig();
  const header = cspHeaderName(mode);
  const requestHeaders = new Headers(req.headers);
  // A nonce or policy sent by the client never reaches the render.
  requestHeaders.delete(NONCE_HEADER);
  requestHeaders.delete(CSP_HEADER);
  requestHeaders.delete(CSP_REPORT_ONLY_HEADER);
  requestHeaders.delete(ADDRESS_LOCALE_HEADER);
  if (address) requestHeaders.set(ADDRESS_LOCALE_HEADER, address.locale);
  const pass = (): NextResponse => {
    const init = { request: { headers: requestHeaders } };
    if (!address || address.locale === BASE_LOCALE) return NextResponse.next(init);
    // Start Next with --hostname 0.0.0.0 or localhost, never 127.0.0.1: nextUrl
    // spells that "localhost", and Next then takes the rewrite for another server
    // and asks itself again without the header.
    const url = req.nextUrl.clone();
    url.pathname = address.path;
    return NextResponse.rewrite(url, init);
  };
  if (!header || req.nextUrl.pathname.startsWith("/api/")) {
    return pass();
  }

  const nonce = createNonce();
  const policy = buildCsp({ nonce, authOrigin, dev: process.env.NODE_ENV === "development" });
  requestHeaders.set(NONCE_HEADER, nonce);
  requestHeaders.set(header, policy);
  const response = pass();
  response.headers.set(header, policy);
  return response;
}

/**
 * A public page. A reader who has chosen another language than
 * English is sent from an English address to that language's; an address in a
 * language stays in it for everybody, and without a choice the address
 * decides, so a search engine sees them all. A visitor without a choice who
 * reads pages in such a language gets the sign-in in it too, for the browser
 * session.
 */
function publicPage(req: NextRequest, address: PublicAddress): NextResponse {
  const chosen = parseLocale(req.cookies.get(LOCALE_COOKIE)?.value);
  if (address.locale === BASE_LOCALE && chosen && chosen !== BASE_LOCALE && !WRITE_METHODS.has(req.method)) {
    const url = req.nextUrl.clone();
    url.pathname = publicPath(address.path, chosen);
    return NextResponse.redirect(url, { status: 307, headers: { "Cache-Control": "private, no-store" } });
  }
  const response = nextWithCsp(req, address);
  const visited = req.cookies.get(VISIT_LOCALE_COOKIE)?.value;
  if (address.locale !== BASE_LOCALE && !chosen && visited !== address.locale) {
    const secure = (req.headers.get("x-forwarded-proto") ?? req.nextUrl.protocol).startsWith("https");
    response.cookies.set(VISIT_LOCALE_COOKIE, address.locale, { path: "/", sameSite: "lax", secure });
  } else if (visited !== undefined && (address.locale === BASE_LOCALE || chosen)) {
    response.cookies.delete(VISIT_LOCALE_COOKIE);
  }
  return response;
}

const WRITE_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

/** The hosts this app answers as: the one the browser addressed (through Traefik or not) and AUTH_URL's. */
function ownHosts(req: NextRequest): Set<string> {
  const hosts = new Set<string>([req.nextUrl.host]);
  const host = req.headers.get("host");
  if (host) hosts.add(host);
  const forwarded = req.headers.get("x-forwarded-host")?.split(",")[0]?.trim();
  if (forwarded) hosts.add(forwarded);
  try {
    if (process.env.AUTH_URL) hosts.add(new URL(process.env.AUTH_URL).host);
  } catch {
    // An AUTH_URL that is not a URL adds nothing; the request's own host still counts.
  }
  return hosts;
}

/**
 * A write with the session cookie that a page on another site sent.
 * SameSite=Lax keeps the cookie off requests from other sites, but not from
 * sibling subdomains (test.example.org next to example.org), which count as the same site. The
 * browser names where a request comes from: Sec-Fetch-Site, and Origin on
 * every write. A request without them (curl, an old browser) is let through,
 * since a page cannot send one without them. A bearer request without the
 * cookie is no CSRF: the page would have to hold the token.
 */
function isCrossSiteWrite(req: NextRequest): boolean {
  if (!WRITE_METHODS.has(req.method) || !hasSessionCookie(req)) return false;
  const site = req.headers.get("sec-fetch-site");
  if (site === "cross-site" || site === "same-site") return true;
  const origin = req.headers.get("origin");
  if (origin === null) return false;
  let host: string;
  try {
    host = new URL(origin).host;
  } catch {
    return true; // "null" (a sandboxed frame, a redirect across sites) or garbage
  }
  return !ownHosts(req).has(host);
}

export async function proxy(req: NextRequest): Promise<NextResponse> {
  const { pathname } = req.nextUrl;

  // Rate limit API endpoints. CSP reports have their own, smaller budget in the
  // route: a page with many violations fires one request each, and they must
  // not use up the budget that saves and polling share behind the same IP.
  if (pathname.startsWith("/api/") && pathname !== CSP_REPORT_PATH) {
    if (isRateLimited(await rateLimitKey(req))) {
      return NextResponse.json(apiErrorBody("tooManyRequests"), { status: 429, headers: { "Retry-After": "60" } });
    }
  }

  const hasBearer = req.headers.get("authorization")?.startsWith("Bearer ") === true;

  // A bearer token reaches only the calls the MCP makes
  // (src/lib/auth/bearer-routes.ts), on public paths too: the wiki's admin
  // routes are public paths that check the user themselves. Checked whether
  // or not a cookie comes along, since a route that finds no valid session
  // falls back to the token. Auth.js's own routes never read one.
  if (hasBearer && pathname.startsWith("/api/") && !pathname.startsWith("/api/auth/") && !bearerRouteAllowed(req.method, pathname)) {
    return NextResponse.json(apiErrorBody("bearerRouteForbidden"), { status: 403 });
  }

  // Auth.js checks its own CSRF token on its routes; a CSP report changes nothing.
  if (pathname.startsWith("/api/") && !pathname.startsWith("/api/auth/") && pathname !== CSP_REPORT_PATH && isCrossSiteWrite(req)) {
    return NextResponse.json(apiErrorBody("crossSiteRequest"), { status: 403 });
  }

  const address = readPublicPath(pathname);
  if (address) return publicPage(req, address);

  if (isPublic(pathname)) {
    return nextWithCsp(req);
  }

  const hasSession = hasSessionCookie(req);

  if (!hasSession && !hasBearer) {
    if (pathname.startsWith("/api/")) {
      return NextResponse.json(apiErrorBody("unauthorized"), { status: 401 });
    }
    const loginUrl = new URL("/login", req.url);
    // The query goes along: an invite link /campaigns/join?code=... lost
    // its code on the way through sign-in.
    loginUrl.searchParams.set("callbackUrl", pathname + req.nextUrl.search);
    return NextResponse.redirect(loginUrl);
  }

  return nextWithCsp(req);
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|fonts|images|music|uploads).*)"],
};
