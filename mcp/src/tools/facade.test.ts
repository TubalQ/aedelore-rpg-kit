import { TokenRef } from "../auth/token-ref.js";
import { test } from "node:test";
import assert from "node:assert/strict";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { createMcpServer, type ServerProfile } from "../server/mcp-factory.js";
import { gmInstructions } from "./utilities.js";

// No app is reachable here: every call below must stop at validation, which
// proves each branch maps onto an operation that exists. A call that does reach
// the API (the rate-limit test) is still retried, without the back-off wait:
// 45 calls at 0.2 + 0.8 s each took 45 s of the suite.
async function connect(profile: ServerProfile): Promise<Client> {
  const server = createMcpServer({
    apiUrl: "http://127.0.0.1:9",
    token: new TokenRef("t", 0, "u"),
    userId: "u",
    isAdmin: false,
    profile,
    api: { retryBaseMs: 0 },
  });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await server.connect(a);
  const client = new Client({ name: "test", version: "1" });
  await client.connect(b);
  return client;
}

test("profiles expose 40 and 23 tools", async () => {
  const counts = await Promise.all((["full", "play"] as const).map(async (p) => (await (await connect(p)).listTools()).tools.length));
  assert.deepEqual(counts, [40, 23]);
});

test("every broad-tool branch reaches an existing operation", async () => {
  const c = await connect("full");
  const calls: Array<[string, Record<string, unknown>]> = [
    ["mark", { session_id: 1, kind: "place", name: "" }],
    ["mark", { session_id: 1, kind: "npc", name: "" }],
    ["mark", { session_id: 1, kind: "item", name: "" }],
    ["mark", { session_id: 1, kind: "read_aloud", name: "" }],
    ["encounter", { session_id: 1, encounter_name: "x", action: "damage" }],
    ["encounter", { session_id: 1, encounter_name: "x", action: "set_hp" }],
    ["give", { campaign_id: 1, character_id: 1, what: "xp" }],
    ["give", { campaign_id: 1, character_id: 1, what: "stash_item" }],
    ["stash", { campaign_id: 1, action: "add_equipment", name: "x" }],
    ["stash", { campaign_id: 1, action: "add_enemy" }],
    ["add_to_session", { session_id: 1, kind: "place", fields: {} }],
    ["add_to_session", { session_id: 1, kind: "npc", fields: {} }],
    ["add_to_session", { session_id: 1, kind: "encounter", fields: {} }],
    ["add_to_session", { session_id: 1, kind: "item", fields: {} }],
    ["add_to_session", { session_id: 1, kind: "read_aloud", fields: {} }],
    ["add_to_session", { session_id: 1, kind: "equipment", fields: {} }],
    ["edit_record", { session_id: 1, kind: "place", name: "x", fields: "no" }],
    ["trash", { action: "restore" }],
    ["ready_campaigns", { action: "read" }],
    ["ready_campaigns", { action: "import" }],
    ["build_character", { character_id: 1, race: "x" }],
    ["equip", { character_id: 1, weapon_name: "x" }],
    ["update_character", { character_id: 1, armor_hp: 1 }],
    ["rest", { action: "short" }],
    ["rest", { action: "release_long" }],
    ["hand_over", { character_id: 1, to: "Bram", kind: "inventory", count: 0 }],
    ["steal", { action: "view" }],
    ["steal", { action: "open", character_id: 1 }],
    ["steal", { action: "take", character_id: 1 }],
    ["steal", { action: "close" }],
    ["steal", { action: "seen" }],
    ["steal", { action: "log" }],
    ["steal", { action: "reset", campaign_id: 1 }],
    ["shop", { action: "status" }],
    ["shop", { action: "catalog" }],
    ["shop", { action: "buy", character_id: 1 }],
    ["shop", { action: "repair" }],
    ["shop", { action: "sell", character_id: 1 }],
    ["shop", { action: "open" }],
    ["shop", { action: "close" }],
    ["shop", { action: "log" }],
    ["shop", { action: "set_item" }],
    ["shop", { action: "haggle" }],
    ["shop", { action: "reroll" }],
    ["shop", { action: "merchant" }],
    ["update_character", { character_id: 1, use_potion: "" }],
  ];
  for (const [name, args] of calls) {
    const r = await c.callTool({ name, arguments: args });
    const text = (r.content as { text: string }[]).map((x) => x.text).join("");
    assert.ok(r.isError, `${name} ${JSON.stringify(args)} should fail validation`);
    assert.doesNotMatch(text, /Internal: operation/, `${name}: ${text}`);
    assert.match(text, /Invalid arguments|Input validation error|Nothing to do/, `${name}: ${text}`);
  }
});

// A pass-through tool counts each call once against its rate limit
// (going through execute twice used to halve the limit to 30 a minute).
test("a pass-through tool is rate limited per call, not per call twice", async () => {
  const c = await connect("full");
  const texts: string[] = [];
  for (let i = 0; i < 45; i++) {
    const r = await c.callTool({ name: "get_session", arguments: { session_id: 1 } });
    texts.push((r.content as { text: string }[]).map((x) => x.text).join(""));
  }
  assert.equal(texts.filter((t) => /Rate limit/.test(t)).length, 0);
});

// /mcp/play pointed to tools it does not have (import_content, edit_record,
// prep prompts). Every tool name in a profile's tool descriptions, server
// instructions, prompts and the GM block of get_campaign_state must be a tool
// that profile offers.
test("a profile's texts only name tools that profile offers", async () => {
  const allNames = (await (await connect("full")).listTools()).tools.map((t) => t.name);
  for (const profile of ["full", "play"] as const) {
    const c = await connect(profile);
    const tools = (await c.listTools()).tools;
    const offered = new Set(tools.map((t) => t.name));
    const texts: Array<[string, string]> = tools.map((t) => [`tool ${t.name}`, t.description ?? ""]);
    texts.push(["instructions", c.getInstructions() ?? ""]);
    texts.push(["get_campaign_state GM block", gmInstructions(profile)]);
    for (const p of (await c.listPrompts()).prompts) {
      const args = Object.fromEntries((p.arguments ?? []).map((a) => [a.name, "1"]));
      const r = await c.getPrompt({ name: p.name, arguments: args });
      texts.push([`prompt ${p.name}`, r.messages.map((m) => (m.content as { text: string }).text).join(" ")]);
    }
    for (const [where, text] of texts) {
      const missing = allNames.filter((n) => !offered.has(n) && new RegExp(`\\b${n}\\b`).test(text));
      assert.deepEqual(missing, [], `${profile} ${where} names tools it lacks`);
    }
  }
});

// Ready campaigns are a prep tool, so only the full profile has them.
test("ready_campaigns is offered on full only", async () => {
  const full = (await (await connect("full")).listTools()).tools.map((t) => t.name);
  const play = (await (await connect("play")).listTools()).tools.map((t) => t.name);
  assert.ok(full.includes("ready_campaigns"));
  assert.ok(!play.includes("ready_campaigns"));
});

test("play offers only the live-play prompts", async () => {
  const names = (await (await connect("play")).listPrompts()).prompts.map((p) => p.name).sort();
  assert.deepEqual(names, ["player_play_session", "run_session"]);
});

// Role tags were set on 78 operations but never reached the client.
test("a pass-through tool shows its operation's role tag", async () => {
  const tools = (await (await connect("full")).listTools()).tools;
  const desc = (name: string): string => tools.find((t) => t.name === name)?.description ?? "";
  assert.match(desc("create_session"), /^\[DM only\] /);
  assert.match(desc("join_campaign"), /^\[Player\] /);
  assert.doesNotMatch(desc("get_campaign_state"), /^\[/);
});

// A validation error named the operation's field (damage, item_id), a
// field the broad tool does not have, so the model could not correct its call.
test("a validation error names the broad tool's field, not the operation's", async () => {
  const c = await connect("full");
  const cases: Array<[string, Record<string, unknown>, string, string]> = [
    ["encounter", { session_id: 1, encounter_name: "x", action: "damage", enemy_name: "e" }, "amount", "damage"],
    ["encounter", { session_id: 1, encounter_name: "x", action: "set_hp", enemy_name: "e" }, "amount", "hp"],
    ["encounter", { session_id: 1, encounter_name: "x", action: "set_status", enemy_name: "e" }, "enemy_status", "status"],
    ["give", { campaign_id: 1, character_id: 1, what: "stash_item" }, "stash_id", "item_id"],
    ["equip", { character_id: 1, weapon_name: "x" }, "weapon_slot", "slot"],
    ["update_character", { character_id: 1, armor_hp: 1 }, "armor_piece", "piece"],
  ];
  for (const [name, args, field, opField] of cases) {
    const r = await c.callTool({ name, arguments: args });
    const text = (r.content as { text: string }[]).map((x) => x.text).join("");
    assert.ok(r.isError, `${name}: ${text}`);
    assert.match(text, new RegExp(`Invalid arguments: .*\\b${field}:`), `${name}: ${text}`);
    assert.doesNotMatch(text, new RegExp(`\\b${opField}:`), `${name}: ${text}`);
  }
});

// Misc DM equipment is put on and taken off via
// equip on /mcp and via update_character on /mcp/play, with no new tool.
test("wear and take_off are on equip (full) and update_character (play)", async () => {
  const fields = async (profile: ServerProfile, tool: string): Promise<string[]> => {
    const tools = (await (await connect(profile)).listTools()).tools;
    return Object.keys(tools.find((t) => t.name === tool)?.inputSchema.properties ?? {});
  };
  for (const [profile, tool] of [["full", "equip"], ["play", "update_character"]] as const) {
    const has = await fields(profile, tool);
    assert.ok(has.includes("wear") && has.includes("take_off"), `${profile} ${tool}: ${has.join(", ")}`);
  }
  assert.ok(!(await fields("full", "update_character")).includes("wear"));
});

test("wear and take_off reach the wear operation", async () => {
  for (const [profile, tool] of [["full", "equip"], ["play", "update_character"]] as const) {
    const c = await connect(profile);
    for (const args of [{ wear: "Ring" }, { take_off: "Ring" }]) {
      const r = await c.callTool({ name: tool, arguments: { character_id: 1, ...args } });
      const text = (r.content as { text: string }[]).map((x) => x.text).join("");
      // No app answers here: the operation ran and failed on the API call.
      assert.ok(r.isError, `${profile} ${tool}: ${text}`);
      assert.doesNotMatch(text, /Internal: operation|Invalid arguments|Nothing to do/, `${profile} ${tool}: ${text}`);
    }
  }
});

test("a validation error inside equipment names the nested field", async () => {
  const c = await connect("full");
  const r = await c.callTool({ name: "stash", arguments: { campaign_id: 1, action: "add_equipment", name: "x" } });
  const text = (r.content as { text: string }[]).map((x) => x.text).join("");
  assert.match(text, /Invalid arguments: .*equipment\.type:/, text);
});

// The summary and the follow-up reach the players' campaign page, so the
// AI is told so before it writes a spoiler there.
test("update_session says the players see the summary and the follow-up", async () => {
  const tools = (await (await connect("full")).listTools()).tools;
  const props = tools.find((t) => t.name === "update_session")?.inputSchema.properties as Record<string, { description?: string }> | undefined;
  assert.match(props?.follow_up?.description ?? "", /Shown to players/);
  assert.match(props?.summary?.description ?? "", /shown to players/);
});

// Removing from the stash deletes for good, so it is its own tool marked
// destructive, and the client can ask first; stash itself only lists and adds.
test("remove_from_stash is destructive and stash is not", async () => {
  const tools = (await (await connect("full")).listTools()).tools;
  const hint = (n: string) => tools.find((t) => t.name === n)?.annotations?.destructiveHint;
  assert.equal(hint("remove_from_stash"), true);
  assert.equal(hint("stash"), false);
});

// The GM block from get_campaign_state names the tool that has
// wear / take_off on each profile (on /mcp, update_character drops it).
test("get_campaign_state's GM block names the wear tool of the profile", async () => {
  const real = globalThis.fetch;
  globalThis.fetch = (async (url: string | URL) => {
    const path = new URL(String(url)).pathname;
    const body = path.endsWith("/characters") || path.endsWith("/sessions") ? [] : { id: 1, name: "Test" };
    return new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
  }) as typeof fetch;
  try {
    for (const [profile, tool] of [["full", "equip"], ["play", "update_character"]] as const) {
      const c = await connect(profile);
      const out = (await c.callTool({ name: "get_campaign_state", arguments: { campaign_id: 1 } })) as { content: { text: string }[] };
      const said = out.content.map((p) => p.text).join("");
      assert.ok(said.includes(`${tool}() with wear / take_off`), `${profile}: ${said.slice(-900)}`);
    }
  } finally {
    globalThis.fetch = real;
  }
});

// The DM sets Void corruption through update_character on both profiles,
// with no new tool; the step goes to its own DM operation.
test("update_character takes void_corruption on both profiles and runs the DM operation", async () => {
  for (const profile of ["full", "play"] as const) {
    const c = await connect(profile);
    const tool = (await c.listTools()).tools.find((t) => t.name === "update_character");
    const props = Object.keys((tool?.inputSchema as { properties?: object } | undefined)?.properties ?? {});
    assert.ok(props.includes("void_corruption"), `${profile}: ${props.join(", ")}`);

    const bad = await c.callTool({ name: "update_character", arguments: { character_id: 1, void_corruption: -1 } });
    assert.ok(bad.isError);
    assert.match((bad.content as { text: string }[]).map((x) => x.text).join(""), /void_corruption/);

    // No app and no game data here: the call gets past validation into the operation.
    const run = await c.callTool({ name: "update_character", arguments: { character_id: 1, void_corruption: 2 } });
    const said = (run.content as { text: string }[]).map((x) => x.text).join("");
    assert.ok(run.isError, said);
    assert.doesNotMatch(said, /Internal: operation|Invalid arguments|Nothing to do/, said);
  }
});

// The DM releases Void corruption through update_character too, with no
// new tool; it goes to its own DM operation, and not together with a step.
test("update_character takes release_void_corruption on both profiles and runs the release operation", async () => {
  for (const profile of ["full", "play"] as const) {
    const c = await connect(profile);
    const tool = (await c.listTools()).tools.find((t) => t.name === "update_character");
    const props = Object.keys((tool?.inputSchema as { properties?: object } | undefined)?.properties ?? {});
    assert.ok(props.includes("release_void_corruption"), `${profile}: ${props.join(", ")}`);

    const both = await c.callTool({ name: "update_character", arguments: { character_id: 1, void_corruption: 2, release_void_corruption: true } });
    assert.ok(both.isError);
    assert.match((both.content as { text: string }[]).map((x) => x.text).join(""), /not both/);

    const bad = await c.callTool({ name: "update_character", arguments: { character_id: 1, release_void_corruption: false } });
    assert.ok(bad.isError);

    // No app and no game data here: the call gets past validation into the operation.
    const run = await c.callTool({ name: "update_character", arguments: { character_id: 1, release_void_corruption: true } });
    const said = (run.content as { text: string }[]).map((x) => x.text).join("");
    assert.ok(run.isError, said);
    assert.doesNotMatch(said, /Internal: operation|Invalid arguments|Nothing to do/, said);
  }
});

// The Void corruption stages are rules data too (the voidCorruption kind): no
// text the model reads names one; they point at get_game_data.
test("no tool description, instruction or prompt names a Void corruption stage", async () => {
  const { serverInstructions, dmPreamble, playerPreamble } = await import("../prompts/preambles.js");
  const { gmInstructions } = await import("./utilities.js");
  const stages = /\bthe (whisper|hunger|seeing|turning)\b/i;
  for (const profile of ["full", "play"] as const) {
    const texts = [serverInstructions(profile), dmPreamble(profile), playerPreamble(profile), gmInstructions(profile)];
    for (const tool of (await (await connect(profile)).listTools()).tools) texts.push(JSON.stringify({ d: tool.description, s: tool.inputSchema }));
    for (const t of texts) assert.doesNotMatch(t, stages, `${profile}: ${t.match(stages)?.[0]}`);
  }
});

// The sorts of misc equipment are rules data (armor wearSlots,
// editable in /system-admin). No text the model reads names them; they point
// at get_game_data, or the answer builds them from the game data.
test("no tool description, instruction or prompt names a wear sort", async () => {
  const { serverInstructions, dmPreamble, playerPreamble } = await import("../prompts/preambles.js");
  const { gmInstructions } = await import("./utilities.js");
  const { PLAYER_PROMPTS } = await import("../prompts/player-prompts.js");
  const sorts = /\b(necklace|ring|rings|trinket|amulet)\b/i;
  for (const profile of ["full", "play"] as const) {
    const texts = [serverInstructions(profile), dmPreamble(profile), playerPreamble(profile), gmInstructions(profile)];
    for (const tool of (await (await connect(profile)).listTools()).tools) texts.push(JSON.stringify({ d: tool.description, s: tool.inputSchema }));
    for (const p of PLAYER_PROMPTS) texts.push(p.buildPrompt({}, "", profile));
    for (const t of texts) assert.doesNotMatch(t, sorts, `${profile}: ${t.match(sorts)?.index}`);
  }
});
