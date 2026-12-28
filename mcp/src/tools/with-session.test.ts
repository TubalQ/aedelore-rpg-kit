import { TokenRef } from "../auth/token-ref.js";
import { test, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { createServer, type IncomingMessage, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { ApiClient } from "../api/client.js";
import { text, withSession } from "./helpers.js";

// The MCP's session writes carry the base (each changed key as read),
// so the app merges them with what the DM's web editor wrote meanwhile; a
// list both changed in the same place comes back as a conflict, which the AI must hear.

let app: Server;
let client: ApiClient;
let puts: Record<string, unknown>[];
let reply: Record<string, unknown>;

async function bodyOf(req: IncomingMessage): Promise<unknown> {
  let raw = "";
  for await (const chunk of req) raw += chunk;
  return raw ? JSON.parse(raw) : null;
}

before(async () => {
  app = createServer(async (req, res) => {
    const body = await bodyOf(req);
    res.writeHead(200, { "content-type": "application/json" });
    if (req.method === "GET") {
      res.end(JSON.stringify({ id: 1, data: { hook: "old", prolog: "p", npcs: [{ name: "Bo" }] } }));
      return;
    }
    puts.push(body as Record<string, unknown>);
    res.end(JSON.stringify(reply));
  });
  await new Promise<void>((r) => app.listen(0, "127.0.0.1", r));
  client = new ApiClient(`http://127.0.0.1:${(app.address() as AddressInfo).port}`);
});

after(() => new Promise<void>((r) => app.close(() => r())));

beforeEach(() => {
  puts = [];
  reply = { id: 1, data: {} };
});

test("sends the changed keys with their values as read", async () => {
  const r = await withSession(client, new TokenRef("t", 0, "u"), 1, async (data) => {
    data.hook = "new";
    data.npcs = [{ name: "Bo" }, { name: "Ida" }];
    return text("ok");
  });
  assert.equal(r.isError, undefined);
  assert.deepEqual(puts, [
    { data: { hook: "new", npcs: [{ name: "Bo" }, { name: "Ida" }] }, base: { hook: "old", npcs: [{ name: "Bo" }] } },
  ]);
});

test("tells the AI what was not saved when the app reports a conflict", async () => {
  reply = { id: 1, data: {}, conflicts: ["npcs"] };
  const r = await withSession(client, new TokenRef("t", 0, "u"), 1, async (data) => {
    data.npcs = [];
    return text("ok");
  });
  assert.equal(r.isError, true);
  assert.match(r.content[0].text, /Not saved: npcs changed elsewhere/);
});

test("changes nothing in a locked session, and runs no side effects", async () => {
  const locked = createServer((req, res) => {
    res.writeHead(200, { "content-type": "application/json" });
    if (req.method !== "GET") puts.push({ unexpected: req.method });
    res.end(JSON.stringify({ id: 1, status: "locked", data: { npcs: [] } }));
  });
  await new Promise<void>((r) => locked.listen(0, "127.0.0.1", r));
  const lockedClient = new ApiClient(`http://127.0.0.1:${(locked.address() as AddressInfo).port}`);
  let ran = false;
  const r = await withSession(lockedClient, new TokenRef("t", 0, "u"), 1, async () => {
    ran = true;
    return text("ok");
  });
  await new Promise<void>((done) => locked.close(() => done()));
  assert.equal(ran, false);
  assert.equal(r.isError, true);
  assert.match(r.content[0].text, /session is locked/);
  assert.deepEqual(puts, []);
});

// The lock orders one user's own calls on a session. Another
// user's call (a stranger trying another group's session id) never waits in
// that queue, nor holds it up.
test("one user's calls on a session wait for each other; another user's do not", async () => {
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  const order: string[] = [];
  const owner = (): TokenRef => new TokenRef("t", 0, "owner");
  const first = withSession(client, owner(), 7, async () => {
    order.push("owner 1 start");
    await gate;
    order.push("owner 1 end");
    return text("ok");
  });
  const second = withSession(client, owner(), 7, async () => {
    order.push("owner 2");
    return text("ok");
  });
  await withSession(client, new TokenRef("t", 0, "stranger"), 7, async () => {
    order.push("stranger");
    return text("ok");
  });
  assert.ok(order.includes("stranger"));
  assert.ok(!order.includes("owner 1 end") && !order.includes("owner 2"), order.join(", "));
  release();
  await Promise.all([first, second]);
  assert.deepEqual(order.filter((o) => o.startsWith("owner")), ["owner 1 start", "owner 1 end", "owner 2"]);
});
