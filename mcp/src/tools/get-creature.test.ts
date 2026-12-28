import { TokenRef } from "../auth/token-ref.js";
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { createMcpServer, type ServerProfile } from "../server/mcp-factory.js";
import { loadGameData } from "../game-data/loader.js";

// get_creature on both profiles, against game data as the app serves it.

const realFetch = globalThis.fetch;
const gameData = {
  weapons: { weapons: [] },
  armor: { armor: [], shields: [], bodyParts: [] },
  spells: {},
  races: { names: [] },
  classes: { names: [] },
  religions: { names: [] },
  creatures: {
    wiki: { book: "bestiary", after: "Threat Level" },
    notes: [],
    tiers: [{ id: "low", labelEn: "Low", hp: { min: 6, max: 12 }, armorHp: null, atk: 1, damage: null, dodge: 1, parry: 1, toughness: 0 }],
    morales: [{ id: "medium", labelEn: "Medium" }],
    creatures: [
      {
        slug: "blink-dog",
        name: "Blink Dog",
        nameSv: "Blinkhund",
        tier: "low",
        swarmTier: null,
        hp: 8,
        armor: null,
        attacks: [{ name: "Bite", atk: 1, damage: "1d4", range: 1, note: null }],
        reactions: { dodge: 1, parry: 1, toughness: 0, block: null },
        traits: ["Blink"],
        morale: "medium",
        victory: null,
      },
    ],
  },
};

before(async () => {
  globalThis.fetch = async (input: string | URL | Request): Promise<Response> => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (url.endsWith("/api/game-data")) return new Response(JSON.stringify(gameData), { status: 200, headers: { "content-type": "application/json" } });
    return new Response("{}", { status: 404 });
  };
  await loadGameData();
});

after(() => {
  globalThis.fetch = realFetch;
});

async function call(profile: ServerProfile, args: Record<string, unknown>): Promise<{ text: string; isError: boolean }> {
  const server = createMcpServer({ apiUrl: "http://127.0.0.1:9", token: new TokenRef("t", 0, "u"), userId: "u", isAdmin: false, profile });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await server.connect(a);
  const client = new Client({ name: "test", version: "1" });
  await client.connect(b);
  const r = await client.callTool({ name: "get_creature", arguments: args });
  return { text: (r.content as { text: string }[]).map((x) => x.text).join(""), isError: r.isError === true };
}

test("both profiles look a creature up by name or slug", async () => {
  for (const profile of ["full", "play"] as const) {
    for (const name of ["Blink Dog", "blink-dog"]) {
      const r = await call(profile, { name });
      assert.equal(r.isError, false, r.text);
      assert.match(r.text, /^# Blink Dog\nSwedish name: Blinkhund\nTier: Low \| HP: 8/);
    }
  }
});

test("a Swedish name finds the creature itself, not as a renamed one", async () => {
  for (const name of ["Blinkhund", "blinkhund"]) {
    const r = await call("play", { name });
    assert.equal(r.isError, false, r.text);
    assert.match(r.text, /^# Blink Dog\n/);
    assert.doesNotMatch(r.text, /is now called/);
  }
});

test("lists a tier, the tiers, and says when nothing matches", async () => {
  assert.match((await call("play", { tier: "low" })).text, /^# Low: 1 creatures\n.*\n- Blink Dog \[blink-dog\]: HP 8/);
  assert.match((await call("play", {})).text, /^# Threat tiers\n- Low \(low, 1 creatures\)/);
  assert.match((await call("play", { name: "dragon" })).text, /No creature named "dragon"/);
  assert.match((await call("play", { tier: "legendary" })).text, /No threat tier "legendary". Tiers: Low\./);
});

test("refuses a one-letter query", async () => {
  const r = await call("full", { name: "x" });
  assert.equal(r.isError, true);
  assert.match(r.text, /Invalid arguments|Input validation error/);
});
