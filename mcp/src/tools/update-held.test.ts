import { TokenRef } from "../auth/token-ref.js";
import { test, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { createServer, type IncomingMessage, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { createMcpServer } from "../server/mcp-factory.js";

// The app reads who holds an item or equipment from the stash from the
// characters holding the entry, so a givenTo patch on such a card showed
// nowhere while the tool answered "Updated". It is refused with the tools
// that hand it out, and nothing is saved. A card without a stash entry
// still takes it. Through the real MCP server against a fake app.

let puts: unknown[];
let app: Server;
let apiUrl: string;
const SESSION = {
  id: 1,
  campaignId: 9,
  sessionNumber: 2,
  data: {
    items: [
      { name: "Map", description: "Old map", stashId: 7, found: false, givenTo: [], visibleTo: "dm" },
      { name: "Note", description: "", stashId: null, found: false, givenTo: [], visibleTo: "dm" },
    ],
    equipment: [{ name: "Blade", type: "weapon", rarity: "rare", stashId: 8, givenTo: [], visibleTo: "dm" }],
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
    if (req.method === "PUT") puts.push(body);
    res.end(JSON.stringify(SESSION));
  });
  await new Promise<void>((r) => app.listen(0, "127.0.0.1", r));
  apiUrl = `http://127.0.0.1:${(app.address() as AddressInfo).port}`;
});
after(() => new Promise<void>((r) => app.close(() => r())));
beforeEach(() => {
  puts = [];
});

async function edit(kind: "item" | "equipment", name: string, fields: Record<string, unknown>): Promise<{ isError: boolean; text: string }> {
  const server = createMcpServer({ apiUrl, token: new TokenRef("t", 0, "u"), userId: "u", isAdmin: false, profile: "full" });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await server.connect(a);
  const client = new Client({ name: "test", version: "1" });
  await client.connect(b);
  const r = await client.callTool({ name: "edit_record", arguments: { session_id: 1, kind, name, fields } });
  await client.close();
  return { isError: !!r.isError, text: (r.content as { text: string }[]).map((x) => x.text).join("") };
}

test("givenTo on an item from the stash is refused with the tools that hand it out, and nothing is saved", async () => {
  const r = await edit("item", "Map", { givenTo: "Aria", notes: "Under the floor" });
  assert.equal(r.isError, true, r.text);
  assert.match(r.text, /Nothing was changed/);
  assert.match(r.text, /mark \(kind "item", given_to\)/);
  assert.match(r.text, /give \(what "stash_item", stash_id 7\)/);
  assert.equal(puts.length, 0);
});

test("givenTo on equipment from the stash is refused the same way", async () => {
  const r = await edit("equipment", "Blade", { givenTo: ["Aria"] });
  assert.equal(r.isError, true, r.text);
  assert.match(r.text, /give \(what "stash_item", stash_id 8\)/);
  assert.doesNotMatch(r.text, /mark/);
  assert.equal(puts.length, 0);
});

test("other fields on a card from the stash, and givenTo on a card without a stash entry, are saved as before", async () => {
  const notes = await edit("item", "Map", { notes: "Under the floor" });
  assert.equal(notes.isError, false, notes.text);
  const given = await edit("item", "Note", { givenTo: "Aria" });
  assert.equal(given.isError, false, given.text);
  assert.equal(puts.length, 2);
  const saved = (puts[1] as { data: { items: { name: string; givenTo: unknown }[] } }).data.items;
  assert.equal(saved.find((it) => it.name === "Note")?.givenTo, "Aria");
});
