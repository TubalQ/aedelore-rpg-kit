import { TokenRef } from "../auth/token-ref.js";
import { test, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { createServer, type IncomingMessage, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { createMcpServer } from "../server/mcp-factory.js";
import { equipmentPatch } from "./session/schemas.js";

// A patch of DM equipment changes only the fields it names. The patch
// schema came from the add schema with .partial(), which still filled in
// rarity "common", so any edit (givenTo, a description) made a legendary
// piece common. Through the real MCP server against a fake app.

let puts: unknown[];
let app: Server;
let apiUrl: string;
const SESSION = {
  id: 1,
  campaignId: 9,
  sessionNumber: 1,
  data: { equipment: [{ name: "Månsvärdet", type: "weapon", rarity: "legendary", description: "Lyser", givenTo: [], visibleTo: "dm" }] },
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

async function edit(fields: Record<string, unknown>): Promise<{ isError: boolean; text: string }> {
  const server = createMcpServer({ apiUrl, token: new TokenRef("t", 0, "u"), userId: "u", isAdmin: false, profile: "full" });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await server.connect(a);
  const client = new Client({ name: "test", version: "1" });
  await client.connect(b);
  const r = await client.callTool({ name: "edit_record", arguments: { session_id: 1, kind: "equipment", name: "Månsvärdet", fields } });
  await client.close();
  return { isError: !!r.isError, text: (r.content as { text: string }[]).map((x) => x.text).join("") };
}

const savedSword = (): Record<string, unknown> =>
  (puts[0] as { data: { equipment: Record<string, unknown>[] } }).data.equipment[0];

test("editing DM equipment keeps its rarity when the patch does not name one", async () => {
  const r = await edit({ description: "Lyser svagt" });
  assert.equal(r.isError, false, r.text);
  assert.equal(savedSword().rarity, "legendary");
  assert.equal(savedSword().description, "Lyser svagt");
  assert.doesNotMatch(r.text, /rarity/);
});

test("a patch that names a rarity still sets it", async () => {
  const r = await edit({ rarity: "rare" });
  assert.equal(r.isError, false, r.text);
  assert.equal(savedSword().rarity, "rare");
});

test("the equipment patch fills in no field it was not given", () => {
  assert.deepEqual(equipmentPatch.parse({ description: "x" }), { description: "x" });
});
