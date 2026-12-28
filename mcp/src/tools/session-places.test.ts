import { TokenRef } from "../auth/token-ref.js";
import { test, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { createServer, type IncomingMessage, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { createMcpServer } from "../server/mcp-factory.js";

// Places live in the campaign stash and a place name is unique in the
// campaign. A new place with a stash place's name is a visit to it; a place
// link the call sets must name a place (in the session, the call or the
// stash), else nothing is saved and the answer lists the nearest names. A
// planned location may also name a scene. Through the real MCP server
// against a fake app.

let puts: unknown[];
let posts: { url: string; body: unknown }[];
let box: Record<string, unknown>[];
let app: Server;
let apiUrl: string;
const SESSION = {
  id: 1,
  campaignId: 9,
  sessionNumber: 1,
  data: {
    places: [{ stashId: 5, name: "Kvarnen", day: 1, time: "noon" }],
    encounters: [{ name: "Bakhållet", location: "Kvarnen", day: 1, time: "noon" }],
    npcs: [{ name: "Gamle", plannedLocation: "Ingenstans", day: 1, time: "noon" }],
    readAloud: [{ title: "Dimman", text: "", linkedType: "npc", linkedTo: "Gamle", day: 1, time: "noon" }],
  },
};

async function bodyOf(req: IncomingMessage): Promise<unknown> {
  let raw = "";
  for await (const chunk of req) raw += chunk;
  return raw ? JSON.parse(raw) : null;
}

before(async () => {
  app = createServer(async (req, res) => {
    const body = await bodyOf(req);
    res.writeHead(200, { "content-type": "application/json" });
    if (req.url?.endsWith("/box")) return res.end(JSON.stringify(box));
    if (req.method === "POST" && req.url?.endsWith("/stash")) {
      posts.push({ url: req.url, body });
      return res.end(JSON.stringify({ id: 50 + posts.length, ...(body as object) }));
    }
    if (req.method === "PUT") puts.push(body);
    res.end(JSON.stringify(SESSION));
  });
  await new Promise<void>((r) => app.listen(0, "127.0.0.1", r));
  apiUrl = `http://127.0.0.1:${(app.address() as AddressInfo).port}`;
});
after(() => new Promise<void>((r) => app.close(() => r())));
beforeEach(() => {
  puts = [];
  posts = [];
  box = [
    { id: 5, kind: "place", data: { name: "Kvarnen", description: "Vid ån" } },
    { id: 6, kind: "place", data: { name: "Tornet", description: "Högt och smalt" } },
    { id: 7, kind: "npc", data: { name: "Torparen" } },
  ];
});

async function call(name: string, args: Record<string, unknown>): Promise<{ isError: boolean; text: string }> {
  const server = createMcpServer({ apiUrl, token: new TokenRef("t", 0, "u"), userId: "u", isAdmin: false, profile: "full" });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await server.connect(a);
  const client = new Client({ name: "test", version: "1" });
  await client.connect(b);
  const r = await client.callTool({ name, arguments: args });
  await client.close();
  return { isError: !!r.isError, text: (r.content as { text: string }[]).map((x) => x.text).join("") };
}

const add = (kind: string, fields: Record<string, unknown>) => call("add_to_session", { session_id: 1, kind, fields });
const saved = (key: string, i = 0): Record<string, unknown>[] => (puts[i] as { data: Record<string, Record<string, unknown>[]> }).data[key];

test("a new place with a stash place's name (in any case) is a visit to it, with the stash's name and description", async () => {
  const r = await add("place", { name: "tornet", description: "Annan text", day: 2, time: "dusk" });
  assert.equal(r.isError, false, r.text);
  assert.match(r.text, /stash place with that name \(stash_id 6\)/);
  assert.match(r.text, /description passed was not used/);
  const visit = saved("places").at(-1)!;
  assert.deepEqual([visit.stashId, visit.name, visit.description, visit.day], [6, "Tornet", "Högt och smalt", 2]);
});

test("a stashId that is no stash place saves nothing", async () => {
  const r = await add("place", { name: "Torparen", description: "", day: 2, time: "dusk", stashId: 7 });
  assert.equal(r.isError, true);
  assert.match(r.text, /not a place/);
  assert.equal(puts.length, 0);
});

test("an NPC at a stash place the session does not visit is fine; at an unknown place nothing is saved and the nearest names are listed", async () => {
  assert.equal((await add("npc", { name: "Vakten", day: 1, time: "noon", plannedLocation: "Tornet" })).isError, false);
  const r = await add("npc", { name: "Vakten", day: 2, time: "noon", plannedLocation: "Torn" });
  assert.equal(r.isError, true);
  assert.match(r.text, /"Torn" is no place or scene/);
  assert.match(r.text, /Nearest: "Tornet"/);
  assert.equal(puts.length, 1);
});

test("an item may name a scene; an encounter may not", async () => {
  assert.equal((await add("item", { name: "Nyckeln", description: "", day: 1, time: "noon", plannedLocation: "Bakhållet" })).isError, false);
  const r = await add("encounter", { name: "Striden", location: "Bakhållet", day: 1, time: "noon" });
  assert.equal(r.isError, true);
  assert.match(r.text, /"Bakhållet" is no place in this session/);
});

test("import_content refuses an unknown place link, takes a place added in the same call, and links new places to the stash", async () => {
  const bad = await call("import_content", {
    session_id: 1,
    content: { npcs: [{ name: "Vakten", day: 1, time: "noon", plannedLocation: "Bron" }] },
  });
  assert.equal(bad.isError, true);
  assert.match(bad.text, /Nothing was saved/);
  assert.equal(puts.length, 0);

  const ok = await call("import_content", {
    session_id: 1,
    content: {
      places: [{ name: "Bron", description: "Smal", day: 2, time: "noon" }, { name: "TORNET", description: "", day: 2, time: "dusk" }],
      npcs: [{ name: "Vakten", day: 2, time: "noon", plannedLocation: "Bron" }],
      readAloud: [{ title: "Vinden", text: "", day: 2, time: "dusk", linkedType: "place", linkedTo: "Tornet" }],
    },
  });
  assert.equal(ok.isError, false, ok.text);
  assert.match(ok.text, /Places and the stash/);
  const places = saved("places");
  assert.deepEqual(places.slice(1).map((p) => [p.name, p.stashId ?? null]), [["Bron", null], ["Tornet", 6]]);
});

test("edit_record refuses a planned location that names no place and leaves an unknown name already there alone", async () => {
  const bad = await call("edit_record", { session_id: 1, kind: "npc", name: "Gamle", fields: { plannedLocation: "Kvarn" } });
  assert.equal(bad.isError, true, bad.text);
  assert.match(bad.text, /Nearest: "Kvarnen"/);
  const ok = await call("edit_record", { session_id: 1, kind: "npc", name: "Gamle", fields: { disposition: "vänlig" } });
  assert.equal(ok.isError, false, ok.text);
  const turned = await call("edit_record", { session_id: 1, kind: "read_aloud", name: "Dimman", fields: { linkedType: "place" } });
  assert.equal(turned.isError, true, "a link turned into a place link must name a place");
});

test("a logged event linked to a place must name one", async () => {
  const bad = await call("log", { session_id: 1, kind: "event", text: "Bron föll", linked_type: "place", linked_to: "Bron" });
  assert.equal(bad.isError, true, bad.text);
  const ok = await call("log", { session_id: 1, kind: "event", text: "Kvarnen brann", linked_type: "place", linked_to: "Kvarnen" });
  assert.equal(ok.isError, false, ok.text);
});

test("the stash tool's add_place makes a place entry", async () => {
  const r = await call("stash", { campaign_id: 9, action: "add_place", name: "Bron", description: "Smal" });
  assert.equal(r.isError, false, r.text);
  assert.deepEqual(posts[0].body, { kind: "place", data: { name: "Bron", description: "Smal", wikiSlug: null } });
});
