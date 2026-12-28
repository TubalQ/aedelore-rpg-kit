import { TokenRef } from "../auth/token-ref.js";
import { test, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { createServer, type IncomingMessage, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { createMcpServer } from "../server/mcp-factory.js";

// Update_character sets silver and copper next to gold, on both
// profiles, sending only the coins passed with the base they were read at.
// Through the real MCP server against a fake app.

let puts: unknown[];
let app: Server;
let apiUrl: string;
const CHARACTER = { id: 1, name: "Aria", data: { gold: 4, silver: 2, copper: 0, food: 6 } };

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
    res.end(JSON.stringify(CHARACTER));
  });
  await new Promise<void>((r) => app.listen(0, "127.0.0.1", r));
  apiUrl = `http://127.0.0.1:${(app.address() as AddressInfo).port}`;
});
after(() => new Promise<void>((r) => app.close(() => r())));
beforeEach(() => {
  puts = [];
});

async function update(profile: "full" | "play", args: Record<string, unknown>): Promise<{ isError: boolean; text: string }> {
  const server = createMcpServer({ apiUrl, token: new TokenRef("t", 0, "u"), userId: "u", isAdmin: false, profile });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await server.connect(a);
  const client = new Client({ name: "test", version: "1" });
  await client.connect(b);
  const r = await client.callTool({ name: "update_character", arguments: { character_id: 1, ...args } });
  await client.close();
  return { isError: !!r.isError, text: (r.content as { text: string }[]).map((x) => x.text).join("") };
}

for (const profile of ["full", "play"] as const) {
  test(`update_character sets silver and copper on ${profile}, and only the coins passed`, async () => {
    const r = await update(profile, { gold: 3, silver: 9, copper: 5 });
    assert.equal(r.isError, false, r.text);
    assert.match(r.text, /Gold 3, Silver 9, Copper 5/);
    assert.deepEqual(puts, [{ data: { gold: 3, silver: 9, copper: 5 }, base: { gold: 4, silver: 2, copper: 0 } }]);

    puts = [];
    const one = await update(profile, { copper: 7 });
    assert.equal(one.isError, false, one.text);
    assert.deepEqual(puts, [{ data: { copper: 7 }, base: { copper: 0 } }]);
  });
}
