import { readdirSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";

// The API's routes as the tests see them: every route.ts under this folder
// and every method it exports. Read from the files, so a new route or method
// is in the list without anyone adding it. For the tests only (the bearer
// list, the anonymous check and the isolation matrix); the app never imports
// this file.

/** This folder: src/app/api. */
export const API_DIR = import.meta.dirname;

export const ROUTE_METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE"] as const;
export type RouteMethod = (typeof ROUTE_METHODS)[number];

/** A value for each [segment], so a route folder becomes a path a request could have. */
export const PARAM_SAMPLES: Readonly<Record<string, string>> = {
  id: "7",
  stashId: "8",
  sessionId: "9",
  playerId: "0b9c3c1e-5f0a-4a8e-9a37-2d1e6f0c4b21",
  messageId: "10",
  userId: "4f7d2a90-1c3e-4b6a-8d5f-0e9b7c6a5d43",
  slug: "dire-wolf",
  pageSlug: "first-steps",
  kind: "races",
  locale: "es",
  "...path": "wiki/map.webp",
  "...nextauth": "session",
};

export interface ApiRoute {
  /** "GET /api/campaigns/[id]", the key the route lists in the tests use. */
  key: string;
  method: RouteMethod;
  /** "/api/campaigns/[id]" */
  route: string;
  /** A concrete path for it: "/api/campaigns/7". */
  sample: string;
  /** The segment values of the sample, as Next hands them to the handler (a catch-all as its parts). */
  sampleParams: Record<string, string | string[]>;
  /** The route module. */
  file: string;
}

function routeFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) return routeFiles(full);
    return entry.name === "route.ts" ? [full] : [];
  });
}

function isRouteMethod(name: string): name is RouteMethod {
  return (ROUTE_METHODS as readonly string[]).includes(name);
}

/** The HTTP methods a route module exports, read from its source. */
export function exportedMethods(source: string): RouteMethod[] {
  const named = [...source.matchAll(/export (?:const|async function|function) (GET|POST|PUT|PATCH|DELETE)\b/g)].map((m) => m[1]);
  const destructured = [...source.matchAll(/export const \{([^}]*)\}/g)].flatMap((m) => m[1].split(",").map((s) => s.trim()));
  return [...named, ...destructured].filter(isRouteMethod);
}

/** Every method of every route module under src/app/api. */
export function apiRoutes(): ApiRoute[] {
  return routeFiles(API_DIR).flatMap((file) => {
    const segments = relative(API_DIR, file).split(sep).slice(0, -1);
    const route = ["/api", ...segments].join("/");
    const sampleParams: Record<string, string | string[]> = {};
    const sample = ["/api", ...segments.map((s) => {
      const param = s.match(/^\[(.+)\]$/)?.[1];
      if (!param) return s;
      if (!(param in PARAM_SAMPLES)) throw new Error(`no sample for [${param}] (${route}); add one to PARAM_SAMPLES`);
      const value = PARAM_SAMPLES[param];
      if (param.startsWith("...")) sampleParams[param.slice(3)] = value.split("/");
      else sampleParams[param] = value;
      return value;
    })].join("/");
    return exportedMethods(readFileSync(file, "utf8")).map((method) => ({ key: `${method} ${route}`, method, route, sample, sampleParams, file }));
  });
}

/**
 * The routes that answer a request without a signed-in user, each with why.
 * Every other method of every route answers 401 itself to an anonymous
 * request (anonymous.test.ts), also those under a public path of the proxy
 * (src/proxy.ts publicPaths), where the route's own check is the only one.
 * An entry here must be a public path in the proxy too, or the proxy would
 * refuse it first. None of these reads or writes a group's data, which is why
 * the isolation matrix (isolation.db.test.ts) leaves them out.
 */
export const PUBLIC_ROUTES: Readonly<Record<string, string>> = {
  // Auth.js's own sign-in, callback, session and sign-out endpoints.
  "GET /api/auth/[...nextauth]": "Auth.js: sign-in, callback and the session read",
  "POST /api/auth/[...nextauth]": "Auth.js: sign-in and sign-out forms, with its own CSRF token",
  "POST /api/auth/register": "creating a local account, before there is one (404 when password sign-in is off)",
  // Pictures the public pages show.
  "GET /api/avatar": "a generated picture from a seed in the query; reads only the theme's avatar style",
  "GET /api/media/[...path]": "uploaded portraits and wiki images, by an unguessable file name",
  "GET /api/book": "the book the landing page offers in the reader's language, or with ?sheet=1 its character sheet, free without an account; only the number of book downloads is saved",
  // Reports the browser sends, also from the sign-in page.
  "POST /api/csp-report": "the browser's CSP violation reports, sent without credentials",
  "POST /api/errors": "error reports from the pages, also from the signed-out ones; rate limited per IP",
  // The rules and the wiki are public; GM-only text is filtered out for everyone but the GM.
  "GET /api/game-data": "the active system's rule data, which the public wiki and the sheet read",
  "GET /api/contracts": "the enum lists the MCP checks its input against; no stored data",
  // The public pages change language too.
  "GET /api/i18n/[locale]": "a language's interface texts from the code, the same for everyone; no stored data",
  "GET /api/wiki": "the public wiki's books",
  "GET /api/wiki/books/[slug]": "one public wiki book with its chapters and pages",
  "GET /api/wiki/books/[slug]/pages/[pageSlug]": "one public wiki page, or where it moved",
  "GET /api/wiki/pages/[id]": "one public wiki page by id",
  "GET /api/wiki/search": "search in the public wiki",
  "GET /api/wiki/tags": "the public wiki's tags",
  // The container's health check, and any deploy tool or monitor on the loopback, ask it before anyone signs in.
  "GET /api/health": "whether the app can reach its database; a direct caller also learns whether live updates and the uploads work",
};

/**
 * The admin areas. Their pages are in English and show the API's own text,
 * so their refusals have no code; rule 4 is about what a player or a DM can
 * meet. Every other route refuses with a code (anonymous.test.ts,
 * isolation.db.test.ts).
 */
export const ADMIN_ROUTE_PREFIXES = ["/api/system-admin", "/api/wiki/admin", "/api/trash/wiki-", "/api/app-settings", "/api/ui-text", "/api/published-campaigns"] as const;

export function isAdminRoute(route: Pick<ApiRoute, "route">): boolean {
  return ADMIN_ROUTE_PREFIXES.some((prefix) => route.route === prefix || route.route.startsWith(prefix.endsWith("-") ? prefix : `${prefix}/`));
}
