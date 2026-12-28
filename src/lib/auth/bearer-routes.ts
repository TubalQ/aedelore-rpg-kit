// What a bearer token may do in the app API.
//
// A bearer token is the Keycloak access token an MCP client (claude.ai,
// chatgpt.com) holds for the user; the MCP server forwards it to this API.
// Before, it was accepted on every route that takes a signed-in user, so a
// leaked token could read the user's sign-in history (IP addresses) and empty
// the trash for good, which no MCP tool does. Now it reaches exactly the calls
// the MCP's API client makes (mcp/src/api/*.ts) and nothing else; src/proxy.ts
// refuses every other request that carries one with the coded 403
// bearerRouteForbidden. bearer-routes.test.ts walks both the MCP's calls and
// the app's routes, so a new MCP call that is missing here, or an entry here
// that no MCP call needs, fails the tests.
//
// An entry is "METHOD path", with the path written as the route's folder under
// src/app/api. HEAD counts as GET.

export const BEARER_ROUTES = [
  // Campaigns, players and the campaign stash
  "GET /api/campaigns",
  "POST /api/campaigns",
  "GET /api/campaigns/[id]",
  "PUT /api/campaigns/[id]",
  "POST /api/campaigns/[id]/share",
  "DELETE /api/campaigns/[id]/share",
  "POST /api/campaigns/join",
  "DELETE /api/campaigns/[id]/leave",
  "GET /api/campaigns/[id]/players",
  "DELETE /api/campaigns/[id]/players/[playerId]",
  "GET /api/campaigns/[id]/player-view",
  "GET /api/campaigns/[id]/characters",
  "POST /api/campaigns/[id]/characters/control",
  // The campaign's shop and the DM's logs of it and of the thefts. Clearing a
  // log is the browser's alone.
  "GET /api/campaigns/[id]/shop",
  "POST /api/campaigns/[id]/shop",
  "GET /api/campaigns/[id]/shop/log",
  "GET /api/campaigns/[id]/thefts",
  "GET /api/campaigns/[id]/sessions",
  "POST /api/campaigns/[id]/sessions",
  "GET /api/campaigns/[id]/box",
  "POST /api/campaigns/[id]/box",
  "POST /api/campaigns/[id]/stash",
  "GET /api/campaigns/[id]/stash/[stashId]",
  // The DM's price, stock and tick of a stash item in the custom shop.
  "PATCH /api/campaigns/[id]/stash/[stashId]/shop",
  "GET /api/creatures/[slug]/enemy",
  // Ready campaigns: list, read and import one as the user's own.
  "GET /api/ready-campaigns",
  "GET /api/ready-campaigns/[id]",
  "POST /api/ready-campaigns/[id]/import",
  // Characters
  "GET /api/characters",
  "POST /api/characters",
  "GET /api/characters/[id]",
  "PUT /api/characters/[id]",
  "POST /api/characters/[id]/lock",
  "POST /api/characters/[id]/xp",
  "POST /api/characters/[id]/race-class",
  // A rest, a drink, a give to another character, stealing and the shop: the
  // app's own endpoints, as the sheet uses them.
  "POST /api/characters/[id]/rest",
  "POST /api/characters/[id]/potion",
  "POST /api/characters/[id]/give",
  "GET /api/characters/[id]/steal",
  "POST /api/characters/[id]/steal",
  "GET /api/characters/[id]/shop",
  "POST /api/characters/[id]/shop",
  // Sessions
  "GET /api/sessions/[id]",
  "PUT /api/sessions/[id]",
  "GET /api/sessions/[id]/table",
  "POST /api/sessions/[id]/lock",
  "DELETE /api/sessions/[id]/lock",
  // Trash: list and restore. Emptying it for good is the browser's alone.
  "GET /api/trash",
  "POST /api/trash/campaigns/[id]",
  "POST /api/trash/characters/[id]",
  "POST /api/trash/sessions/[id]",
  "POST /api/trash/wiki-books/[id]",
  "POST /api/trash/wiki-chapters/[id]",
  "POST /api/trash/wiki-pages/[id]",
] as const;

export type BearerRoute = (typeof BEARER_ROUTES)[number];

// What a route segment in [brackets] may be. Ids are digits (parseId takes
// nothing else); a user id or a slug is any one segment. Nothing matches a
// slash, so an entry always means the same route folder.
const SEGMENT_PATTERNS: Record<string, string> = {
  id: "\\d+",
  stashId: "\\d+",
  playerId: "[^/]+",
  slug: "[^/]+",
};

interface CompiledRoute {
  entry: BearerRoute;
  method: string;
  pattern: RegExp;
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function compile(entry: BearerRoute): CompiledRoute {
  const [method, path] = entry.split(" ");
  const source = path
    .split("/")
    .map((segment) => {
      const param = segment.match(/^\[(\w+)\]$/)?.[1];
      if (!param) return escapeRegExp(segment);
      const pattern = SEGMENT_PATTERNS[param];
      if (!pattern) throw new Error(`bearer-routes: no pattern for [${param}] in "${entry}"`);
      return pattern;
    })
    .join("/");
  return { entry, method, pattern: new RegExp(`^${source}$`) };
}

const COMPILED: readonly CompiledRoute[] = BEARER_ROUTES.map(compile);

/** The entry that lets a bearer token make this call, or null. */
export function matchBearerRoute(method: string, pathname: string): BearerRoute | null {
  const verb = method.toUpperCase() === "HEAD" ? "GET" : method.toUpperCase();
  return COMPILED.find((route) => route.method === verb && route.pattern.test(pathname))?.entry ?? null;
}

/** May a request with a bearer token make this call? */
export function bearerRouteAllowed(method: string, pathname: string): boolean {
  return matchBearerRoute(method, pathname) !== null;
}
