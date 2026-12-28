import { test, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { createMcpServer } from "./mcp-factory.js";
import { ApiClient } from "../api/client.js";
import { authorizeSessionToken } from "../auth/session-auth.js";
import { TokenRef } from "../auth/token-ref.js";

// The tools of a session were closures over the token string it began
// with, so a renewed token meant a new session. Now they read the session's
// TokenRef on every call: after a renewal the same MCP session goes on and
// calls the app with the new token.

let app: Server;
let apiUrl: string;
let bearers: string[];
let onRequest: (() => number) | null;
const SESSION = { id: 1, campaignId: 9, sessionNumber: 1, data: { places: [] } };

before(async () => {
  app = createServer((req, res) => {
    bearers.push(req.headers.authorization ?? "");
    const status = onRequest ? onRequest() : 200;
    req.resume();
    req.on("end", () => {
      res.writeHead(status, { "content-type": "application/json" });
      // Adding a place reads the campaign stash (its places) first.
      const ok = req.url?.endsWith("/box") ? [] : SESSION;
      res.end(JSON.stringify(status === 200 ? ok : { error: "down" }));
    });
  });
  await new Promise<void>((r) => app.listen(0, "127.0.0.1", r));
  apiUrl = `http://127.0.0.1:${(app.address() as AddressInfo).port}`;
});
after(() => new Promise<void>((r) => app.close(() => r())));
beforeEach(() => {
  bearers = [];
  onRequest = null;
});

const sameUser = async (authHeader: string | undefined) => ({
  token: authHeader?.replace(/^Bearer /, "") ?? "",
  userId: "u",
  exp: 2000,
  isAdmin: false,
});

test("after a token renewal the same session calls the app with the new token", async () => {
  const session = { token: new TokenRef("first", 1000, "u"), userId: "u" };
  const server = createMcpServer({ apiUrl, token: session.token, userId: "u", isAdmin: false, profile: "full" });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await server.connect(a);
  const client = new Client({ name: "test", version: "1" });
  await client.connect(b);

  const add = async (name: string): Promise<void> => {
    const r = await client.callTool({
      name: "add_to_session",
      arguments: { session_id: 1, kind: "place", fields: { name, description: "", day: 1, time: "noon" } },
    });
    assert.equal(r.isError, undefined, JSON.stringify(r.content));
  };

  await add("Bron");
  assert.ok(bearers.length > 0);
  assert.ok(bearers.every((h) => h === "Bearer first"), bearers.join(", "));

  const auth = await authorizeSessionToken(session, "Bearer second", sameUser);
  assert.deepEqual(auth, { ok: true, swapped: true });

  bearers = [];
  await add("Kvarnen");
  assert.ok(bearers.length > 0);
  assert.ok(bearers.every((h) => h === "Bearer second"), bearers.join(", "));
  await client.close();
});

test("a retry after a renewal uses the new token", async () => {
  const token = new TokenRef("first", 1000, "u");
  // The first attempt fails while the client renews its token meanwhile.
  onRequest = () => {
    if (bearers.length > 1) return 200;
    token.offer("second", 2000);
    return 503;
  };
  const api = new ApiClient(apiUrl);
  await api.request("/api/sessions/1", token);
  assert.deepEqual(bearers, ["Bearer first", "Bearer second"]);
});

test("a public call sends no bearer", async () => {
  const api = new ApiClient(apiUrl);
  await api.request("/api/wiki", null);
  assert.deepEqual(bearers, [""]);
});
