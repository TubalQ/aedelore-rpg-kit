import { readdirSync } from "node:fs";
import { resolve } from "node:path";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { apiRoutes, type ApiRoute } from "@/app/api/route-inventory";
import { BEARER_ROUTES, bearerRouteAllowed, matchBearerRoute, type BearerRoute } from "./bearer-routes";

// A bearer token reaches exactly the calls the MCP makes.
// This walks both sides: every call in the MCP's API client (mcp/src/api/*.ts)
// and every method of every route under src/app/api (route-inventory.ts).

interface McpCall {
  fn: string;
  method: string;
  path: string;
  withToken: boolean;
}

/** Every call the MCP's API client can make, recorded by calling each exported function. */
async function mcpCalls(): Promise<McpCall[]> {
  // The MCP's config is read on import (its own test script sets the same).
  vi.stubEnv("KEYCLOAK_ISSUER", "https://example.invalid");
  vi.stubEnv("KEYCLOAK_CLIENT_ID", "test");
  vi.stubEnv("KEYCLOAK_CLIENT_SECRET", "test");
  vi.stubEnv("LOG_LEVEL", "error");
  const { ApiClient } = await import("../../../mcp/src/api/client");
  const { TokenRef } = await import("../../../mcp/src/auth/token-ref");
  const modules = {
    campaigns: await import("../../../mcp/src/api/campaigns"),
    characters: await import("../../../mcp/src/api/characters"),
    "ready-campaigns": await import("../../../mcp/src/api/ready-campaigns"),
    sessions: await import("../../../mcp/src/api/sessions"),
    trash: await import("../../../mcp/src/api/trash"),
    wiki: await import("../../../mcp/src/api/wiki"),
  };
  const listed = readdirSync(resolve(__dirname, "../../../mcp/src/api")).filter((f) => f.endsWith(".ts") && !f.endsWith(".test.ts") && f !== "client.ts");
  expect(listed.map((f) => f.replace(/\.ts$/, "")).sort()).toEqual(Object.keys(modules).sort());

  const calls: McpCall[] = [];
  let current = "";
  class Recorder extends ApiClient {
    constructor() {
      super("http://app.invalid");
    }
    override async request<T>(path: string, token: InstanceType<typeof TokenRef> | null, options?: { method?: string }): Promise<T> {
      calls.push({ fn: current, method: options?.method ?? "GET", path: path.split("?")[0], withToken: token !== null });
      return null as T;
    }
  }
  const client = new Recorder();
  const token = new TokenRef("token", 0, "u1");
  // The trash types restore_item offers (mcp/src/tools/trash.ts).
  const trashTypes = ["campaign", "character", "session", "wiki-book", "wiki-chapter", "wiki-page"];

  for (const [name, mod] of Object.entries(modules)) {
    for (const [fn, value] of Object.entries(mod)) {
      if (typeof value !== "function") continue;
      current = `${name}.${fn}`;
      const call = value as (...args: unknown[]) => Promise<unknown>;
      if (name === "trash" && fn === "restoreItem") {
        for (const type of trashTypes) await call(client, token, type, 7);
      } else {
        await call(client, token, 7, 8, 9);
      }
    }
  }
  return calls;
}

describe("what a bearer token may call", () => {
  let routes: ApiRoute[];
  let calls: McpCall[];

  beforeAll(async () => {
    routes = apiRoutes();
    calls = await mcpCalls();
  });

  it("allows every call the MCP makes with the user's token", () => {
    const refused = calls.filter((c) => c.withToken && !bearerRouteAllowed(c.method, c.path));
    expect(refused).toEqual([]);
  });

  it("lists no call that the MCP does not make", () => {
    const used = new Set(calls.filter((c) => c.withToken).map((c) => matchBearerRoute(c.method, c.path)));
    const unused = BEARER_ROUTES.filter((entry) => !used.has(entry));
    expect(unused).toEqual([]);
  });

  it("names only routes and methods that exist", () => {
    const existing = new Set(routes.map((r) => `${r.method} ${r.route}`));
    expect(BEARER_ROUTES.filter((entry) => !existing.has(entry))).toEqual([]);
  });

  it("refuses every other method of every route, and no entry matches another route", () => {
    const listed = new Set<string>(BEARER_ROUTES);
    const wrong = routes
      .map((r) => ({ ...r, expected: listed.has(`${r.method} ${r.route}`), got: bearerRouteAllowed(r.method, r.sample) }))
      .filter((r) => r.expected !== r.got);
    expect(wrong).toEqual([]);
  });

  it.each([
    ["GET", "/api/account/login-history"],
    ["POST", "/api/account/delete"],
    ["PUT", "/api/account/password"],
    ["PUT", "/api/account/preferences"],
    ["DELETE", "/api/trash/campaigns/7"],
    ["DELETE", "/api/trash/characters/7"],
    ["DELETE", "/api/trash/sessions/7"],
    ["DELETE", "/api/campaigns/7"],
    ["DELETE", "/api/characters/7"],
    ["DELETE", "/api/sessions/7"],
    ["PUT", "/api/system-admin/races"],
    ["POST", "/api/wiki/admin/pages"],
    ["GET", "/api/campaigns/7/events"],
    // The campaign chat is for the people at the table, never an MCP token.
    ["GET", "/api/campaigns/7/chat"],
    ["PATCH", "/api/campaigns/7/chat"],
    ["GET", "/api/campaigns/7/chat/messages"],
    ["POST", "/api/campaigns/7/chat/messages"],
    ["DELETE", "/api/campaigns/7/chat/messages/5"],
    ["POST", "/api/campaigns/7/chat/read"],
    ["POST", "/api/campaigns/7/chat/blocks"],
    ["DELETE", "/api/campaigns/7/chat/blocks/4f7d2a90-1c3e-4b6a-8d5f-0e9b7c6a5d43"],
  ])("refuses %s %s", (method, path) => {
    expect(bearerRouteAllowed(method, path)).toBe(false);
  });

  it("matches whole segments only", () => {
    expect(bearerRouteAllowed("GET", "/api/campaigns/7")).toBe(true);
    expect(bearerRouteAllowed("HEAD", "/api/campaigns/7")).toBe(true);
    expect(bearerRouteAllowed("GET", "/api/campaigns/7/")).toBe(false);
    expect(bearerRouteAllowed("GET", "/api/campaigns/7x")).toBe(false);
    expect(bearerRouteAllowed("GET", "/api/campaigns/7/players/../../../account/login-history")).toBe(false);
    expect(bearerRouteAllowed("POST", "/api/campaigns/join")).toBe(true);
    expect(bearerRouteAllowed("PUT", "/api/campaigns/join")).toBe(false);
  });

  it("knows each entry by its own type", () => {
    const entry: BearerRoute | null = matchBearerRoute("GET", "/api/trash");
    expect(entry).toBe("GET /api/trash");
  });
});
