import { TokenRef } from "../auth/token-ref.js";
import { test, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { createServer, type IncomingMessage, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { createMcpServer } from "../server/mcp-factory.js";

// Add_to_session keeps visibleTo (a hidden NPC stays hidden) and refuses
// unknown fields instead of dropping them and answering OK. Through the real
// MCP server against a fake app.

let puts: unknown[];
let posts: { url: string; body: unknown }[];
let box: Record<string, unknown>[];
let app: Server;
let apiUrl: string;
const SESSION = { id: 1, campaignId: 9, sessionNumber: 1, data: { places: [{ name: "Kvarnen", day: 1, time: "noon" }] } };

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
  box = [];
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
const savedNpcs = (i = 0): Record<string, unknown>[] => (puts[i] as { data: { npcs: Record<string, unknown>[] } }).data.npcs;
const npc = (fields: Record<string, unknown> = {}) => ({ name: "Färjkarlen", day: 1, time: "noon", plannedLocation: "Kvarnen", ...fields });

test("an NPC added as dm-only is saved dm-only", async () => {
  const r = await add("npc", { name: "Spionen", day: 1, time: "noon", plannedLocation: "Kvarnen", visibleTo: "dm" });
  assert.equal(r.isError, false, r.text);
  const npcs = (puts[0] as { data: { npcs: Record<string, unknown>[] } }).data.npcs;
  assert.equal(npcs[0].visibleTo, "dm");
});

// Get_session shows "[visible to <<player-text ...>>Aria<</player-text>>]".
test("a character name copied with its frame into visibleTo is saved as the bare name", async () => {
  const r = await add("npc", npc({ visibleTo: ['<<player-text field="character.name">>Aria<</player-text>>'] }));
  assert.equal(r.isError, false, r.text);
  assert.deepEqual(savedNpcs()[0].visibleTo, ["Aria"]);
});

test("an unknown field is refused by name and nothing is saved", async () => {
  const r = await add("place", { name: "Bron", description: "", day: 1, time: "noon", hidden: true });
  assert.equal(r.isError, true);
  assert.match(r.text, /hidden/);
  assert.equal(puts.length, 0);
});

// A second record with the same name, day and time could never be found again.
test("a duplicate of an existing record is refused and nothing is saved", async () => {
  const r = await add("place", { name: "Kvarnen", description: "", day: 1, time: "noon" });
  assert.equal(r.isError, true);
  assert.match(r.text, /already exists/);
  assert.equal(puts.length, 0);
});

test("the same name on another day is fine", async () => {
  const r = await add("place", { name: "Kvarnen", description: "", day: 2, time: "noon" });
  assert.equal(r.isError, false, r.text);
  assert.equal(puts.length, 1);
});

// NPCs live in the campaign stash. A new NPC is linked to the stash NPC
// with exactly its name when precisely one has it, and the answer says so.

test("an NPC with the name of exactly one stash NPC is linked to it, with the stash's role and description", async () => {
  box = [
    { id: 7, kind: "npc", data: { name: "Färjkarlen", role: "Färjkarl", description: "Tar betalt i silver" } },
    { id: 8, kind: "quest", data: { name: "Färjkarlen", description: "" } },
    { id: 9, kind: "npc", data: { name: "färjkarlen den yngre", role: "", description: "" } },
  ];
  const r = await add("npc", npc({ role: "Vakt" }));
  assert.equal(r.isError, false, r.text);
  assert.match(r.text, /linked to the stash NPC with that name \(stash_id 7\)/);
  assert.match(r.text, /role passed were not used/);
  const saved = savedNpcs()[0];
  assert.deepEqual([saved.stashId, saved.role, saved.description], [7, "Färjkarl", "Tar betalt i silver"]);
});

test("new: true makes a separate NPC, and the flag is not saved", async () => {
  box = [{ id: 7, kind: "npc", data: { name: "Färjkarlen", role: "", description: "" } }];
  const r = await add("npc", npc({ new: true }));
  assert.equal(r.isError, false, r.text);
  assert.equal(savedNpcs()[0].stashId, undefined);
  assert.equal("new" in savedNpcs()[0], false);
  assert.doesNotMatch(r.text, /linked/);
});

test("with several stash NPCs of that name a new one is made, and the answer lists them", async () => {
  box = [
    { id: 7, kind: "npc", data: { name: "Färjkarlen" } },
    { id: 8, kind: "npc", data: { name: "Färjkarlen" } },
  ];
  const r = await add("npc", npc());
  assert.equal(r.isError, false, r.text);
  assert.match(r.text, /stash_id 7, 8/);
  assert.equal(savedNpcs()[0].stashId, undefined);
});

test("stashId picks a stash NPC, and an unknown one saves nothing", async () => {
  box = [{ id: 7, kind: "npc", data: { name: "Färjkarlen", role: "Färjkarl", description: "" } }];
  const ok = await add("npc", npc({ name: "Någon", stashId: 7 }));
  assert.equal(ok.isError, false, ok.text);
  assert.deepEqual([savedNpcs()[0].stashId, savedNpcs()[0].name], [7, "Färjkarlen"]);
  const bad = await add("npc", npc({ stashId: 99 }));
  assert.equal(bad.isError, true);
  assert.equal(puts.length, 1);
});

test("import_content makes one stash NPC for a new name that stands twice", async () => {
  const r = await call("import_content", {
    session_id: 1,
    content: { npcs: [npc({ role: "Färjkarl" }), npc({ day: 2 }), npc({ name: "Vakten" })] },
  });
  assert.equal(r.isError, false, r.text);
  assert.equal(posts.length, 1);
  assert.equal((posts[0].body as { kind: string }).kind, "npc");
  assert.deepEqual(savedNpcs().map((n) => n.stashId), [51, 51, undefined]);
  assert.match(r.text, /stands 2 times and is one new stash NPC \(stash_id 51\)/);
});

test("import_content checks duplicates under the stash NPC's name a stashId gives", async () => {
  box = [{ id: 7, kind: "npc", data: { name: "Färjkarlen", role: "Färjkarl", description: "" } }];
  // Passed as "Någon", saved as the entry's "Färjkarlen" on the same day and time as the first.
  const r = await call("import_content", { session_id: 1, content: { npcs: [npc(), npc({ name: "Någon", stashId: 7 })] } });
  assert.equal(r.isError, true, r.text);
  assert.match(r.text, /Nothing imported\. Duplicates/);
  assert.equal(puts.length, 0);
});

test("the stash tool's add_npc makes an NPC entry", async () => {
  const r = await call("stash", { campaign_id: 9, action: "add_npc", name: "Färjkarlen", role: "Färjkarl" });
  assert.equal(r.isError, false, r.text);
  assert.deepEqual(posts[0].body, { kind: "npc", data: { name: "Färjkarlen", role: "Färjkarl", description: "" } });
  assert.match(r.text, /stash_id 51/);
});
