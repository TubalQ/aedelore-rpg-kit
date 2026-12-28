import { TokenRef } from "../auth/token-ref.js";
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { createMcpServer } from "../server/mcp-factory.js";
import { loadGameData } from "../game-data/loader.js";
import { runOp } from "./safe-tool.js";

// get_campaign lists the sessions from their summaries, and get_campaign_state
// reads in full only the sessions it shows (the latest ten and the current
// one). What both tools say must be what they said when they read every
// session whole.

const CAMPAIGN = 4;

// Thirteen sessions; the current one (the latest that is not locked) is session 2,
// older than the latest ten, so it is read whole on its own.
const SESSIONS = Array.from({ length: 13 }, (_, i) => {
  const n = i + 1;
  return {
    id: 100 + n,
    campaignId: CAMPAIGN,
    sessionNumber: n,
    title: `Chapter ${n}`,
    date: n % 3 === 0 ? null : `2026-0${(n % 9) + 1}-10`,
    status: n <= 2 ? "active" : "locked",
    started: true,
    data: {
      sessionNotes: n % 4 === 0 ? {} : { summary: `What happened in session ${n}.`, followUp: n === 13 ? "Find the key." : "" },
      turningPoints: n % 4 === 0 ? [{ description: `Choice ${n}` }] : [],
      eventLog: n === 2 ? [{ day: "3", time: "Evening", text: "The party reached the mill." }] : [],
      places: n === 2 ? [{ name: "Mill", visited: true }, { name: "Tower", visited: false }] : [],
      encounters: n === 2 ? [{ name: "Wolves", status: "planned", location: "Road" }] : [],
    },
  };
});

const summaryOf = (s: (typeof SESSIONS)[number]): Record<string, unknown> => {
  const { data, ...columns } = s;
  return { ...columns, encounters: data.encounters.map((e) => ({ name: e.name, location: e.location })) };
};

/** Whether the fake app knows ?view=summary and ?ids= (false: every list is the whole rows, as before). */
let honourQuery = true;
const sessionRequests: string[] = [];

function sessionsAnswer(url: URL): unknown[] {
  sessionRequests.push(url.search);
  // Not in session order, as no caller may rely on it.
  const all = [...SESSIONS].reverse();
  if (!honourQuery) return all;
  const ids = url.searchParams.get("ids")?.split(",").map(Number);
  const picked = ids ? all.filter((s) => ids.includes(s.id)) : all;
  return url.searchParams.get("view") === "summary" ? picked.map(summaryOf) : picked;
}

const API: Record<string, unknown> = {
  "/api/game-data": {
    weapons: { weapons: [] },
    armor: { armor: [], shields: [], bodyParts: ["chest"] },
    spells: {},
    races: { names: [] },
    classes: { names: [] },
    religions: { names: [] },
  },
  [`/api/campaigns/${CAMPAIGN}`]: { id: CAMPAIGN, name: "Northern Road", description: "A long walk.", shareCode: "ABC123" },
  [`/api/campaigns/${CAMPAIGN}/characters`]: [],
};

const realFetch = globalThis.fetch;

before(async () => {
  globalThis.fetch = async (input: string | URL | Request): Promise<Response> => {
    const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
    const body = url.pathname === `/api/campaigns/${CAMPAIGN}/sessions` ? sessionsAnswer(url) : API[url.pathname];
    if (body === undefined) return new Response(JSON.stringify({ error: "not found" }), { status: 404 });
    return new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
  };
  await loadGameData();
});

after(() => {
  globalThis.fetch = realFetch;
});

function newServer(): ReturnType<typeof createMcpServer> {
  return createMcpServer({ apiUrl: "http://app.test", token: new TokenRef("t", 0, "u"), userId: "u", isAdmin: false, profile: "full" });
}

/** get_campaign is an operation the broader tools run, not a tool of its own: run as they run it. */
async function callOp(name: string, args: Record<string, unknown>): Promise<string> {
  const r = await runOp(newServer(), name, args);
  return r.content.map((c) => c.text).join("");
}

async function call(name: string, args: Record<string, unknown>): Promise<string> {
  if (name === "get_campaign") return callOp(name, args);
  const server = newServer();
  const [a, b] = InMemoryTransport.createLinkedPair();
  await server.connect(a);
  const client = new Client({ name: "test", version: "1" });
  await client.connect(b);
  const r = await client.callTool({ name, arguments: args });
  return (r.content as { text: string }[]).map((c) => c.text).join("");
}

async function both(name: string): Promise<{ before: string; now: string; requests: string[] }> {
  honourQuery = false;
  const old = await call(name, { campaign_id: CAMPAIGN });
  honourQuery = true;
  sessionRequests.length = 0;
  const now = await call(name, { campaign_id: CAMPAIGN });
  return { before: old, now, requests: [...sessionRequests] };
}

test("get_campaign lists the sessions from their summaries and says the same", async () => {
  const { before, now, requests } = await both("get_campaign");
  assert.equal(now, before);
  assert.deepEqual(requests, ["?view=summary"]);
  assert.ok(now.includes("Sessions (13):\n"), now);
  assert.ok(now.includes("  - #1 (2026-02-10) [active] id=101\n"), now);
  assert.ok(now.includes("  - #3 (no date) [locked] id=103\n"), now);
});

test("get_campaign_state reads whole only the latest ten sessions and the current one, and says the same", async () => {
  const { before, now, requests } = await both("get_campaign_state");
  assert.equal(now, before);
  assert.equal(requests.length, 2);
  assert.equal(requests[0], "?view=summary");
  const ids = new URLSearchParams(requests[1]).get("ids")?.split(",").map(Number).sort((x, y) => x - y);
  assert.deepEqual(ids, [102, 104, 105, 106, 107, 108, 109, 110, 111, 112, 113]);
  assert.ok(now.includes("Sessions: 13 (11 locked, 2 open)"), now);
  assert.ok(now.includes("(last 10 of 13;"), now);
  assert.ok(now.includes("- #13 Chapter 13 (session_id 113, locked): What happened in session 13. Next: Find the key."), now);
  assert.ok(now.includes("- #12 Chapter 12 (session_id 112, locked): key moments: Choice 12"), now);
  assert.ok(now.includes("## Current session #2 (session_id 102)"), now);
  assert.ok(now.includes("The party reached the mill."), now);
  assert.ok(now.includes('Not yet reached: encounter "Wolves" [planned], place "Tower"'), now);
});
