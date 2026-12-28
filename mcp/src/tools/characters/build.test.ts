import { test } from "node:test";
import assert from "node:assert/strict";
import { abilitySlots } from "./build.js";

// The slots come from spellSlots, like in the app.
test("ability slots follow the class's spellSlots", () => {
  assert.equal(abilitySlots({ spellSlots: 12, startingEquipment: {} }), 12);
  assert.equal(abilitySlots({ spellSlots: 3, startingEquipment: { abilities: 3 } }), 3);
});

test("a class without a usable spellSlots gets the default 3", () => {
  assert.equal(abilitySlots(undefined), 3);
  assert.equal(abilitySlots({ spellSlots: "12" }), 3);
});

// The prompts send the model to get_game_data("classes") for the slots, so
// the answer shows them per class, read from the game data.
test("get_game_data classes shows each class's ability slots", async () => {
  const { TokenRef } = await import("../../auth/token-ref.js");
  const { Client } = await import("@modelcontextprotocol/sdk/client/index.js");
  const { InMemoryTransport } = await import("@modelcontextprotocol/sdk/inMemory.js");
  const { createMcpServer } = await import("../../server/mcp-factory.js");
  const { loadGameData } = await import("../../game-data/loader.js");
  const gameData = {
    weapons: { weapons: [] },
    armor: { armor: [], shields: [], bodyParts: [] },
    spells: {},
    races: { names: [] },
    classes: { names: ["Seer", "Brute"], data: { Seer: { abilityType: "arcana", spellSlots: 12 }, Brute: { abilityType: "weakened", spellSlots: 3 } } },
    religions: { names: [] },
  };
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (): Promise<Response> =>
    new Response(JSON.stringify(gameData), { status: 200, headers: { "content-type": "application/json" } });
  try {
    await loadGameData();
    const server = createMcpServer({ apiUrl: "http://app.test", token: new TokenRef("t", 0, "u"), userId: "u", isAdmin: false, profile: "full" });
    const [a, b] = InMemoryTransport.createLinkedPair();
    await server.connect(a);
    const client = new Client({ name: "test", version: "1" });
    await client.connect(b);
    const r = await client.callTool({ name: "get_game_data", arguments: { type: "classes" } });
    await client.close();
    const said = (r.content as { text: string }[]).map((x) => x.text).join("");
    assert.match(said, /\*\*Seer\*\*\n {2}Ability Type: arcana\n {2}Ability slots: 12\n/);
    assert.match(said, /\*\*Brute\*\*\n {2}Ability Type: weakened\n {2}Ability slots: 3/);
  } finally {
    globalThis.fetch = realFetch;
  }
});

// A retired class or religion is kept by the characters that have it
// and never offered for a new choice: the lists leave it out and name it on
// one closing line, and its spells stay, marked.
test("get_game_data leaves a retired class or religion out of the choices and marks it", async () => {
  const { TokenRef } = await import("../../auth/token-ref.js");
  const { Client } = await import("@modelcontextprotocol/sdk/client/index.js");
  const { InMemoryTransport } = await import("@modelcontextprotocol/sdk/inMemory.js");
  const { createMcpServer } = await import("../../server/mcp-factory.js");
  const { loadGameData } = await import("../../game-data/loader.js");
  const gameData = {
    weapons: { weapons: [] },
    armor: { armor: [], shields: [], bodyParts: [] },
    spells: { Seer: [{ name: "Glimpse", arcana: 2 }], Ghost: [{ name: "Wail", weakened: 1 }] },
    races: { names: [] },
    classes: {
      names: ["Seer", "Ghost"],
      data: { Seer: { abilityType: "arcana", spellSlots: 12 }, Ghost: { abilityType: "weakened", spellSlots: 3, retired: true } },
    },
    religions: {
      names: ["Old Way", "New Way"],
      data: { "Old Way": { description: "Gone.", retired: true }, "New Way": { description: "Here." } },
    },
  };
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (): Promise<Response> =>
    new Response(JSON.stringify(gameData), { status: 200, headers: { "content-type": "application/json" } });
  try {
    await loadGameData();
    const server = createMcpServer({ apiUrl: "http://app.test", token: new TokenRef("t", 0, "u"), userId: "u", isAdmin: false, profile: "full" });
    const [a, b] = InMemoryTransport.createLinkedPair();
    await server.connect(a);
    const client = new Client({ name: "test", version: "1" });
    await client.connect(b);
    const said = async (type: string): Promise<string> =>
      ((await client.callTool({ name: "get_game_data", arguments: { type } })).content as { text: string }[]).map((x) => x.text).join("");
    const classes = await said("classes");
    const religions = await said("religions");
    const spells = await said("spells");
    await client.close();
    assert.match(classes, /\*\*Seer\*\*/);
    assert.doesNotMatch(classes, /\*\*Ghost\*\*/);
    assert.match(classes, /Retired \(existing characters only, cannot be chosen\): Ghost$/);
    assert.match(religions, /\*\*New Way\*\*: Here\./);
    assert.doesNotMatch(religions, /\*\*Old Way\*\*/);
    assert.match(religions, /Retired \(existing characters only, cannot be chosen\): Old Way$/);
    assert.match(spells, /## Seer\n/);
    assert.match(spells, /## Ghost \(retired: existing characters only\)\n- \*\*Wail\*\*/);
  } finally {
    globalThis.fetch = realFetch;
  }
});
