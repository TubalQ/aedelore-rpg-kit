import { test } from "node:test";
import assert from "node:assert/strict";
import { mergeEnemies } from "./session-state.js";

// Replacing the enemy list keeps maxHp and notes of the enemies that stay.
test("an existing enemy keeps its maxHp and notes when the list is replaced", () => {
  const existing = [{ name: "Goblin", hp: 3, maxHp: 7, notes: "flees at 2 hp", disposition: "enemy" }];
  const [g] = mergeEnemies(existing, [{ name: "Goblin", hp: 2 }]);
  assert.equal(g.hp, 2);
  assert.equal(g.maxHp, 7);
  assert.equal(g.notes, "flees at 2 hp");
});

test("each existing enemy is matched once, and a new one starts at full hp", () => {
  const existing = [{ name: "Goblin", hp: 1, maxHp: 7, notes: "a" }];
  const out = mergeEnemies(existing, [{ name: "Goblin", hp: 1 }, { name: "Goblin", hp: 7 }, { name: "Wolf", hp: 9 }]);
  assert.deepEqual(out.map((e) => [e.maxHp, e.notes]), [[7, "a"], [7, ""], [9, ""]]);
});

test("given maxHp and notes win", () => {
  const [g] = mergeEnemies([{ name: "Goblin", hp: 3, maxHp: 7, notes: "a" }], [{ name: "Goblin", hp: 3, maxHp: 10, notes: "b" }]);
  assert.deepEqual([g.maxHp, g.notes], [10, "b"]);
});

// An enemy's status survives a replaced enemy list unless it is given.
test("status is kept when left out and defaults to fighting", () => {
  const out = mergeEnemies([{ name: "Goblin", hp: 3, maxHp: 7, status: "fled" }], [{ name: "Goblin", hp: 3 }, { name: "Orc", hp: 9 }]);
  assert.deepEqual(out.map((e) => e.status), ["fled", "fighting"]);
  const [g] = mergeEnemies([{ name: "Goblin", hp: 3, status: "fled" }], [{ name: "Goblin", hp: 3, status: "captured" }]);
  assert.equal(g.status, "captured");
});

// A copy of a template keeps where it came from; the tool input has no fields for it.
test("a copy keeps its template or creature when the list is replaced", () => {
  const existing = [
    { name: "Sentry 1", hp: 12, maxHp: 12, templateId: 5, templateAt: "2026-11-27T10:00:00.000Z" },
    { name: "Blink Dog", hp: 8, maxHp: 8, creature: "blink-dog", creatureRev: "rev1", templateAt: null },
  ];
  const out = mergeEnemies(existing, [{ name: "Sentry 1", hp: 3 }, { name: "Blink Dog", hp: 8 }, { name: "Orc", hp: 9 }]);
  assert.deepEqual(out.map((e) => [e.templateId, e.creature, e.creatureRev, e.templateAt]), [
    [5, undefined, undefined, "2026-11-27T10:00:00.000Z"],
    [undefined, "blink-dog", "rev1", null],
    [undefined, undefined, undefined, undefined],
  ]);
});

// The enemy schema once filled in "enemy" for a left-out disposition, so a
// replaced list turned an ally into an enemy before mergeEnemies could keep it.
test("a replaced enemy list keeps an ally's disposition when it is left out", async () => {
  const { encounterPatch } = await import("./session/schemas.js");
  const fields = encounterPatch.parse({ enemies: [{ name: "Mira", hp: 4 }, { name: "Orc", hp: 9 }] });
  assert.equal(fields.enemies?.[0].disposition, undefined);
  const out = mergeEnemies([{ name: "Mira", hp: 6, maxHp: 6, disposition: "ally" }], fields.enemies ?? []);
  assert.deepEqual(out.map((e) => e.disposition), ["ally", "enemy"]);
});

// Through the real MCP server against a fake app: edit_record keeps the ally,
// and an enemy added without a disposition is an enemy.
test("edit_record keeps an ally and add_to_session makes a new enemy an enemy", async () => {
  const { TokenRef } = await import("../auth/token-ref.js");
  const { Client } = await import("@modelcontextprotocol/sdk/client/index.js");
  const { InMemoryTransport } = await import("@modelcontextprotocol/sdk/inMemory.js");
  const { createMcpServer } = await import("../server/mcp-factory.js");
  const session = {
    id: 1,
    campaignId: 9,
    sessionNumber: 1,
    data: {
      places: [{ name: "Bron", day: 1, time: "noon" }],
      encounters: [{ name: "Bakhållet", location: "Bron", day: 1, time: "noon", enemies: [{ name: "Mira", hp: 6, maxHp: 6, disposition: "ally" }] }],
    },
  };
  const puts: { data: Record<string, Record<string, unknown>[]> }[] = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
    if (init?.method === "PUT") puts.push(JSON.parse(String(init.body)));
    const body = url.pathname === "/api/sessions/1" ? session : url.pathname.endsWith("/box") ? [] : { error: "not found" };
    return new Response(JSON.stringify(body), { status: "error" in body ? 404 : 200, headers: { "content-type": "application/json" } });
  };
  try {
    const call = async (name: string, args: Record<string, unknown>): Promise<string> => {
      const server = createMcpServer({ apiUrl: "http://app.test", token: new TokenRef("t", 0, "u"), userId: "u", isAdmin: false, profile: "full" });
      const [a, b] = InMemoryTransport.createLinkedPair();
      await server.connect(a);
      const client = new Client({ name: "test", version: "1" });
      await client.connect(b);
      const r = await client.callTool({ name, arguments: args });
      await client.close();
      const said = (r.content as { text: string }[]).map((x) => x.text).join("");
      assert.ok(!r.isError, said);
      return said;
    };

    await call("edit_record", { session_id: 1, kind: "encounter", name: "Bakhållet", fields: { enemies: [{ name: "Mira", hp: 4 }, { name: "Orc", hp: 9 }] } });
    assert.deepEqual(puts[0].data.encounters[0].enemies, [
      { name: "Mira", hp: 4, disposition: "ally", maxHp: 6, notes: "", status: "fighting" },
      { name: "Orc", hp: 9, disposition: "enemy", maxHp: 9, notes: "", status: "fighting" },
    ]);

    await call("add_to_session", { session_id: 1, kind: "encounter", fields: { name: "Vadet", location: "Bron", day: 1, time: "noon", enemies: [{ name: "Varg", hp: 5 }] } });
    assert.equal(puts[1].data.encounters.at(-1)?.name, "Vadet");
    assert.equal((puts[1].data.encounters.at(-1)?.enemies as Record<string, unknown>[])[0].disposition, "enemy");
  } finally {
    globalThis.fetch = realFetch;
  }
});
