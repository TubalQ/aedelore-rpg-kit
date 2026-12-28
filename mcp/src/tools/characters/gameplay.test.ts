import { TokenRef } from "../../auth/token-ref.js";
import { test, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { createServer, type IncomingMessage, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { createMcpServer } from "../../server/mcp-factory.js";
import { DM_FIELD, dmValue, playerTextInline } from "../player-text.js";

// The MCP set HP above max HP (with a warning), where the app's DM
// control endpoint holds it at the maximum. HP and arcana now stop at the
// sheet's maximum, and the answer says what was stored.

let app: Server;
let apiUrl: string;
let puts: Array<Record<string, unknown>>;
let sheet: Record<string, unknown>;

async function bodyOf(req: IncomingMessage): Promise<unknown> {
  let raw = "";
  for await (const chunk of req) raw += chunk;
  return raw ? JSON.parse(raw) : null;
}

before(async () => {
  app = createServer(async (req, res) => {
    const body = await bodyOf(req);
    res.writeHead(200, { "content-type": "application/json" });
    if (req.method === "PUT") puts.push(body as Record<string, unknown>);
    res.end(JSON.stringify({ id: 1, name: "Aria", data: sheet }));
  });
  await new Promise<void>((r) => app.listen(0, "127.0.0.1", r));
  apiUrl = `http://127.0.0.1:${(app.address() as AddressInfo).port}`;
});

after(() => new Promise<void>((r) => app.close(() => r())));

beforeEach(() => {
  puts = [];
  sheet = { hp: 5, maxHp: 12, arcana: 1, maxArcana: 4, willpower: 0 };
});

async function update(args: Record<string, unknown>): Promise<{ text: string; isError: boolean }> {
  const server = createMcpServer({ apiUrl, token: new TokenRef("t", 0, "u"), userId: "u", isAdmin: false, profile: "play" });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await server.connect(a);
  const client = new Client({ name: "test", version: "1" });
  await client.connect(b);
  const r = await client.callTool({ name: "update_character", arguments: { character_id: 1, ...args } });
  return { text: (r.content as { text: string }[]).map((c) => c.text).join(""), isError: r.isError === true };
}

test("HP and arcana above the maximum are stored as the maximum, and the answer says so", async () => {
  const r = await update({ hp: 20, arcana: 9, willpower: 2 });
  assert.equal(r.isError, false, r.text);
  assert.deepEqual(puts.map((p) => p.data), [{ hp: 12, arcana: 4, willpower: 2 }]);
  assert.match(r.text, /hp 12 \(its maximum on the sheet; 20 was asked\)/);
  assert.match(r.text, /arcana 4 \(its maximum on the sheet; 9 was asked\)/);
  assert.match(r.text, /willpower 2(?! \()/);
});

test("a value within the maximum is stored as asked", async () => {
  const r = await update({ hp: 12 });
  assert.deepEqual(puts.map((p) => p.data), [{ hp: 12 }]);
  assert.doesNotMatch(r.text, /maximum/);
});

test("a sheet without a maximum yet holds nothing back", async () => {
  sheet = { hp: 0, maxHp: 0 };
  await update({ hp: 7 });
  assert.deepEqual(puts.map((p) => p.data), [{ hp: 7 }]);
});

test("willpower, bleed and weakened above their limits are refused, nothing is saved", async () => {
  for (const args of [{ willpower: 4 }, { bleed: 7 }, { weakened: 7 }]) {
    const r = await update(args);
    assert.equal(r.isError, true, JSON.stringify(args));
  }
  assert.deepEqual(puts, []);
});

// get_campaign_state shows a player NPC names framed as the DM's words, and
// the sheet shows each relationship framed as the player's. The AI sends the
// whole list back to update_relationships, so a frame copied with a value is
// taken off before it is stored.
test("update_relationships stores the words inside a dm-text or player-text frame", async () => {
  sheet = {
    relationships: [
      { name: "Old Marta", relation: "Neutral", notes: "", archived: false },
      { name: "Bo", relation: "Rival", notes: "Left town", archived: true },
      { name: "Gone", relation: "", notes: "", archived: true },
    ],
  };
  const server = createMcpServer({ apiUrl, token: new TokenRef("t", 0, "u"), userId: "u", isAdmin: false, profile: "full" });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await server.connect(a);
  const client = new Client({ name: "test", version: "1" });
  await client.connect(b);
  const r = await client.callTool({
    name: "update_relationships",
    arguments: {
      character_id: 1,
      relationships: [
        { name: dmValue(DM_FIELD.npcName, "Old Marta"), relation: playerTextInline("relationship.relation", "Ally") },
        { name: playerTextInline("relationship.name", "Bo"), notes: playerTextInline("relationship.notes", "Owes us") },
      ],
    },
  });
  assert.equal(r.isError === true, false, JSON.stringify(r.content));
  // The archived Bo is now active again, so only Gone stays archived.
  assert.deepEqual(puts.map((p) => p.data), [
    {
      relationships: [
        { name: "Old Marta", relation: "Ally", notes: "", archived: false },
        { name: "Bo", relation: "", notes: "Owes us", archived: false },
        { name: "Gone", relation: "", notes: "", archived: true },
      ],
    },
  ]);
});
