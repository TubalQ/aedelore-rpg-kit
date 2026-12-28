import { describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { PUBLIC_ROUTES, apiRoutes, isAdminRoute, type ApiRoute } from "./route-inventory";

// Every method of every API route answers 401 to a request without a
// signed-in user, except the PUBLIC_ROUTES (route-inventory.ts). A new route
// is in the list by itself; one that forgets its sign-in check fails here,
// also under a public path of the proxy (the wiki's admin routes), where the
// route's own check is the only one. The database is not there: a
// route that reaches it before checking the user fails too, since rule 6 puts
// the check first. Outside the admin areas the 401 has the code the page
// shows in the player's language (rule 4).

vi.mock("@/lib/auth/api-auth", () => ({
  sessionAuth: async () => null,
  apiAuth: async () => null,
}));
const untouchable = vi.hoisted(
  () =>
    new Proxy(
      {},
      {
        get(_target, prop) {
          // A thenable check (await, a mock's own probing) is no use of the database.
          if (prop === "then" || typeof prop === "symbol") return undefined;
          throw new Error(`the database was used before the sign-in check (db.${prop})`);
        },
      },
    ),
);
vi.mock("@/lib/db/client", () => ({ db: untouchable }));

type Handler = (req: NextRequest, ctx: { params: Promise<Record<string, string | string[]>> }) => Promise<Response>;

function isHandler(value: unknown): value is Handler {
  return typeof value === "function";
}

async function handlerOf(route: ApiRoute): Promise<Handler> {
  const mod: Record<string, unknown> = await import(/* @vite-ignore */ route.file);
  const handler = mod[route.method];
  if (!isHandler(handler)) throw new Error(`${route.key}: ${route.method} is not a function`);
  return handler;
}

const routes = apiRoutes();
const guarded = routes.filter((r) => !Object.hasOwn(PUBLIC_ROUTES, r.key));

describe("an anonymous request", () => {
  it("lists only public routes that exist", () => {
    const existing = new Set(routes.map((r) => r.key));
    expect(Object.keys(PUBLIC_ROUTES).filter((key) => !existing.has(key))).toEqual([]);
  });

  it("finds the routes", () => {
    // A broken walk would make every check below pass on nothing.
    expect(guarded.length).toBeGreaterThan(60);
  });

  it("reaches every public route through the proxy", async () => {
    const { proxy } = await import("@/proxy");
    const refused: string[] = [];
    for (const route of routes.filter((r) => Object.hasOwn(PUBLIC_ROUTES, r.key))) {
      const res = await proxy(new NextRequest(`http://localhost${route.sample}`, { method: route.method }));
      if (res.headers.get("x-middleware-next") !== "1") refused.push(`${route.key}: ${res.status}`);
    }
    expect(refused).toEqual([]);
  });

  it.each(guarded.map((r): [string, ApiRoute] => [r.key, r]))("%s answers 401", async (_key, route) => {
    const handler = await handlerOf(route);
    const res = await handler(new NextRequest(`http://localhost${route.sample}`, { method: route.method }), {
      params: Promise.resolve(route.sampleParams),
    });
    const body = await res.text();
    expect({ status: res.status, body }).toMatchObject({ status: 401 });
    if (!isAdminRoute(route)) expect(JSON.parse(body)).toEqual({ error: "Unauthorized", code: "unauthorized" });
  });

  it("refuses with a code at the proxy too", async () => {
    const { proxy } = await import("@/proxy");
    const res = await proxy(new NextRequest("http://localhost/api/characters", { method: "GET" }));
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: "Unauthorized", code: "unauthorized" });
  });
});
