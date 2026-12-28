import { TokenRef } from "../auth/token-ref.js";
import { test, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { createServer, type IncomingMessage, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { createMcpServer, type ServerProfile } from "../server/mcp-factory.js";
import { loadGameData } from "../game-data/loader.js";

// Enemies from templates: stash add_enemy makes an enemy template, and
// encounter add_from_stash copies a template or a bestiary creature into an
// encounter, numbered as the app numbers them, with full HP and the source
// remembered. Through the real MCP server against a fake app.

const realFetch = globalThis.fetch;
let puts: { data: { encounters?: { name: string; enemies: Record<string, unknown>[] }[] } }[];
let posts: { url: string; body: unknown }[];
let creatureCounts: number[];
let app: Server;
let apiUrl: string;
let session: Record<string, unknown>;

const SENTRY = { name: "Sentry", maxHp: 12, role: "Guard", disposition: "", armor: "Chain", weapon: "Spear", atkBonus: "+2", dmg: "1d8", notes: "" };
const HOUND = { name: "Blink Dog", maxHp: 8, role: "Low", disposition: "", armor: "", weapon: "Bite", atkBonus: "+1", dmg: "1d4", notes: "Reactions: Dodge +1" };

async function bodyOf(req: IncomingMessage): Promise<unknown> {
  let raw = "";
  for await (const chunk of req) raw += chunk;
  return raw ? JSON.parse(raw) : null;
}

before(async () => {
  app = createServer(async (req, res) => {
    const body = await bodyOf(req);
    const json = (status: number, v: unknown) => {
      res.writeHead(status, { "content-type": "application/json" });
      res.end(JSON.stringify(v));
    };
    const url = req.url ?? "";
    if (req.method === "GET" && url === "/api/campaigns/9/stash/5") return json(200, { id: 5, kind: "enemy", data: SENTRY, updatedAt: "2026-11-27T10:00:00.000Z" });
    if (req.method === "GET" && url === "/api/campaigns/9/stash/6") return json(200, { id: 6, kind: "npc", data: { name: "Oda" }, updatedAt: "2026-11-27T10:00:00.000Z" });
    if (req.method === "GET" && url.startsWith("/api/campaigns/9/stash/")) return json(404, { error: "Stash entry not found" });
    if (req.method === "GET" && url.startsWith("/api/creatures/blink-dog/enemy")) {
      creatureCounts.push(Number(new URL(url, "http://x").searchParams.get("count")));
      return json(200, { creature: "blink-dog", name: "Blink Dog", template: HOUND, creatureRev: "rev1", templateAt: "2026-11-26T08:00:00.000Z" });
    }
    if (req.method === "POST" && url.endsWith("/stash")) {
      posts.push({ url, body });
      return json(201, { id: 77 });
    }
    if (req.method === "PUT") {
      puts.push(body as (typeof puts)[number]);
      return json(200, session);
    }
    return json(200, session);
  });
  await new Promise<void>((r) => app.listen(0, "127.0.0.1", r));
  apiUrl = `http://127.0.0.1:${(app.address() as AddressInfo).port}`;

  globalThis.fetch = async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (url.endsWith("/api/game-data")) {
      const gameData = {
        weapons: { weapons: [] },
        armor: { armor: [], shields: [], bodyParts: [] },
        spells: {},
        races: { names: [] },
        classes: { names: [] },
        religions: { names: [] },
        creatures: {
          tiers: [{ id: "low", labelEn: "Low", hp: { min: 6, max: 12 }, armorHp: null, atk: 1, damage: null, dodge: 1, parry: 1, toughness: 0 }],
          morales: [],
          creatures: [{ slug: "blink-dog", name: "Blink Dog", tier: "low", swarmTier: null, hp: 8, armor: null, attacks: [], reactions: { dodge: 1, parry: 1, toughness: 0, block: null }, traits: [], morale: "", victory: null }],
        },
      };
      return new Response(JSON.stringify(gameData), { status: 200, headers: { "content-type": "application/json" } });
    }
    // The contract check after a game-data load: no app to compare with here.
    if (url.endsWith("/api/contracts")) return new Response("{}", { status: 404 });
    return realFetch(input, init);
  };
  await loadGameData();
});

after(async () => {
  globalThis.fetch = realFetch;
  await new Promise<void>((r) => app.close(() => r()));
});

beforeEach(() => {
  puts = [];
  posts = [];
  creatureCounts = [];
  session = {
    id: 1,
    campaignId: 9,
    sessionNumber: 1,
    data: { encounters: [{ name: "Bridge", day: 1, time: "noon", status: "planned", enemies: [{ name: "Sentry", hp: 12, maxHp: 12 }] }] },
  };
});

async function call(name: string, args: Record<string, unknown>, profile: ServerProfile = "full"): Promise<{ isError: boolean; text: string }> {
  const server = createMcpServer({ apiUrl, token: new TokenRef("t", 0, "u"), userId: "u", isAdmin: false, profile });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await server.connect(a);
  const client = new Client({ name: "test", version: "1" });
  await client.connect(b);
  const r = await client.callTool({ name, arguments: args });
  await client.close();
  return { isError: !!r.isError, text: (r.content as { text: string }[]).map((x) => x.text).join("") };
}

const fromStash = (args: Record<string, unknown>, profile?: ServerProfile) =>
  call("encounter", { session_id: 1, encounter_name: "Bridge", action: "add_from_stash", ...args }, profile);
const savedEnemies = () => puts[0].data.encounters![0].enemies;

test("stash add_enemy makes an enemy template with the given fields", async () => {
  const r = await call("stash", { campaign_id: 9, action: "add_enemy", name: "Sentry", enemy: { maxHp: 12, atkBonus: "+2", notes: "Holds the bridge" } });
  assert.equal(r.isError, false, r.text);
  assert.deepEqual(posts[0].body, { kind: "enemy", data: { name: "Sentry", maxHp: 12, atkBonus: "+2", notes: "Holds the bridge" } });
  assert.match(r.text, /stash_id 77/);
});

test("copies of a stash template are numbered after the enemy already there, with full HP and the template", async () => {
  for (const profile of ["full", "play"] as const) {
    puts = [];
    const r = await fromStash({ stash_id: 5, count: 3 }, profile);
    assert.equal(r.isError, false, r.text);
    const enemies = savedEnemies();
    assert.deepEqual(enemies.map((e) => [e.name, e.hp, e.maxHp, e.status, e.templateId, e.templateAt]), [
      ["Sentry", 12, 12, undefined, undefined, undefined],
      ["Sentry 2", 12, 12, "fighting", 5, "2026-11-27T10:00:00.000Z"],
      ["Sentry 3", 12, 12, "fighting", 5, "2026-11-27T10:00:00.000Z"],
      ["Sentry 4", 12, 12, "fighting", 5, "2026-11-27T10:00:00.000Z"],
    ]);
    assert.equal(enemies[1].weapon, "Spear");
  }
});

test("copies of a bestiary creature, by name or slug, take the app's fields and remember the creature", async () => {
  for (const creature of ["Blink Dog", "blink-dog"]) {
    puts = [];
    const r = await fromStash({ creature, count: 2 });
    assert.equal(r.isError, false, r.text);
    const added = savedEnemies().slice(1);
    assert.deepEqual(added.map((e) => [e.name, e.hp, e.creature, e.creatureRev, e.templateAt, e.atkBonus]), [
      ["Blink Dog 1", 8, "blink-dog", "rev1", "2026-11-26T08:00:00.000Z", "+1"],
      ["Blink Dog 2", 8, "blink-dog", "rev1", "2026-11-26T08:00:00.000Z", "+1"],
    ]);
  }
  assert.deepEqual(creatureCounts, [2, 2]);
});

test("an unknown template or creature, or a stash entry of another kind, saves nothing and says why", async () => {
  const unknown = await fromStash({ stash_id: 404 });
  assert.equal(unknown.isError, true);
  const npc = await fromStash({ stash_id: 6 });
  assert.equal(npc.isError, true);
  assert.match(npc.text, /not an enemy template/);
  const dragon = await fromStash({ creature: "dragon" });
  assert.equal(dragon.isError, true);
  assert.match(dragon.text, /No creature named "dragon"/);
  const both = await fromStash({ stash_id: 5, creature: "blink-dog" });
  assert.equal(both.isError, true);
  assert.equal(puts.length, 0);
});

test("a replaced enemy list keeps where each copy came from", async () => {
  (session.data as { encounters: { enemies: Record<string, unknown>[] }[] }).encounters[0].enemies = [
    { name: "Sentry 2", hp: 12, maxHp: 12, templateId: 5, templateAt: "2026-11-27T10:00:00.000Z" },
  ];
  const r = await call("edit_record", { session_id: 1, kind: "encounter", name: "Bridge", fields: { enemies: [{ name: "Sentry 2", hp: 4 }] } });
  assert.equal(r.isError, false, r.text);
  assert.deepEqual(savedEnemies().map((e) => [e.name, e.hp, e.templateId, e.templateAt]), [["Sentry 2", 4, 5, "2026-11-27T10:00:00.000Z"]]);
});
