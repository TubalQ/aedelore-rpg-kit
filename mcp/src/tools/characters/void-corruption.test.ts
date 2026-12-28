import { TokenRef } from "../../auth/token-ref.js";
import { test, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { createServer, type IncomingMessage, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { ApiClient } from "../../api/client.js";
import { releaseVoidCorruption, setVoidCorruption } from "./void-corruption.js";

// The DM sets the Void corruption step through the app's DM endpoint,
// under the character's campaign. The tool checks the step against the stages
// it knows first, and reports the stage the app saved.

const STAGES = [
  { name: "One", description: "", boon: "+2 Insight.", abilityName: "Truths", ability: "Ask one question.", price: "Flames flicker." },
  { name: "Two", description: "", boon: "+2 Grit.", abilityName: "", ability: "+3 once.", price: "Resist DC 13." },
  { name: "Last", description: "", boon: "", abilityName: "", ability: "Entities pass.", price: "The DM takes over.", gmTakesOver: true },
];

let app: Server;
let client: ApiClient;
let posts: Array<{ url: string; body: unknown }>;
let character: Record<string, unknown>;
let saved: { status: number; body: unknown };

async function bodyOf(req: IncomingMessage): Promise<unknown> {
  let raw = "";
  for await (const chunk of req) raw += chunk;
  return raw ? JSON.parse(raw) : null;
}

before(async () => {
  app = createServer(async (req, res) => {
    const body = await bodyOf(req);
    if (req.method === "GET") {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify(character));
      return;
    }
    posts.push({ url: req.url ?? "", body });
    res.writeHead(saved.status, { "content-type": "application/json" });
    res.end(JSON.stringify(saved.body));
  });
  await new Promise<void>((r) => app.listen(0, "127.0.0.1", r));
  client = new ApiClient(`http://127.0.0.1:${(app.address() as AddressInfo).port}`);
});

after(() => new Promise<void>((r) => app.close(() => r())));

beforeEach(() => {
  posts = [];
  character = { id: 5, name: "Ylva", campaignId: 7, data: { voidCorruption: 1 } };
  saved = { status: 200, body: { id: 5, data: { voidCorruption: 2 } } };
});

const token = new TokenRef("t", 0, "u");

test("sends the level to the DM endpoint of the character's campaign and names the saved stage", async () => {
  const r = await setVoidCorruption(client, token, 5, 2, STAGES);
  assert.equal(r.isError, undefined);
  assert.deepEqual(posts, [{ url: "/api/campaigns/7/characters/control", body: { action: "setVoidCorruption", characterId: 5, level: 2 } }]);
  const said = r.content[0].text;
  assert.match(said, /^<<player-text field="character\.name">>Ylva<<\/player-text>>: \*\*Void corruption:\*\* 2\/3, Two\. Boon: \+2 Grit\. Void ability: \+3 once\. Price: Resist DC 13\./);
  assert.match(said, /The player sees the meter/);
});

test("at the stage where the DM takes over, says that the DM now plays the character", async () => {
  saved = { status: 200, body: { id: 5, data: { voidCorruption: 3 } } };
  const said = (await setVoidCorruption(client, token, 5, 3, STAGES)).content[0].text;
  assert.match(said, /The DM has taken over this character/);
  assert.match(said, /From now on you play this character\. /);
});

test("refuses a step above the stages, a system without stages and a character in no campaign, and sends nothing", async () => {
  const above = await setVoidCorruption(client, token, 5, 4, STAGES);
  assert.equal(above.isError, true);
  assert.match(above.content[0].text, /goes from 0 to 3 \(one step per stage: 1 One, 2 Two, 3 Last\)/);

  const none = await setVoidCorruption(client, token, 5, 1, []);
  assert.equal(none.isError, true);
  assert.match(none.content[0].text, /no Void corruption stages/);

  character = { id: 5, name: "Ylva", campaignId: null, data: {} };
  const alone = await setVoidCorruption(client, token, 5, 1, STAGES);
  assert.equal(alone.isError, true);
  assert.match(alone.content[0].text, /in no campaign/);
  assert.deepEqual(posts, []);
});

test("refuses a lower step from the stage where the DM takes over, and sends nothing", async () => {
  character = { id: 5, name: "Ylva", campaignId: 7, data: { voidCorruption: 3 } };
  const lower = await setVoidCorruption(client, token, 5, 2, STAGES);
  assert.equal(lower.isError, true);
  assert.match(lower.content[0].text, /can no longer be lowered step by step.*release_void_corruption: true/);
  assert.deepEqual(posts, []);
  // Before that stage the DM lowers freely.
  character = { id: 5, name: "Ylva", campaignId: 7, data: { voidCorruption: 2 } };
  assert.equal((await setVoidCorruption(client, token, 5, 1, STAGES)).isError, undefined);
  assert.equal(posts.length, 1);
});

test("a refusal from the app (not the campaign's DM) reaches the caller as an error", async () => {
  saved = { status: 404, body: { error: "Character not found, or you are not the DM of the campaign.", code: "notDmOrNotFound" } };
  await assert.rejects(setVoidCorruption(client, token, 5, 1, STAGES), /API 404: .*not the DM of the campaign/);
});

// The DM releases the character to 0 from any stage, through its own
// action on the DM endpoint, also from the stage where the DM takes over.
test("a release sends its own action under the character's campaign, from the stage where the DM took over", async () => {
  character = { id: 5, name: "Ylva", campaignId: 7, data: { voidCorruption: 3 } };
  saved = { status: 200, body: { id: 5, data: { voidCorruption: 0 } } };
  const r = await releaseVoidCorruption(client, token, 5, STAGES);
  assert.equal(r.isError, undefined);
  assert.deepEqual(posts, [{ url: "/api/campaigns/7/characters/control", body: { action: "releaseVoidCorruption", characterId: 5 } }]);
  const said = r.content[0].text;
  assert.match(said, /^<<player-text field="character\.name">>Ylva<<\/player-text>>: released from Void corruption \(step 3 to 0\)\. \*\*Void corruption:\*\* 0\/3 \(no stage\)/);
  assert.match(said, /The player plays the character again/);
});

test("a release before the last stage says the bonuses stop counting", async () => {
  saved = { status: 200, body: { id: 5, data: { voidCorruption: 0 } } };
  const said = (await releaseVoidCorruption(client, token, 5, STAGES)).content[0].text;
  assert.match(said, /step 1 to 0/);
  assert.match(said, /stage bonuses no longer count/);
});

test("a release is refused in a system without stages and for a character in no campaign, and sends nothing", async () => {
  assert.equal((await releaseVoidCorruption(client, token, 5, [])).isError, true);
  character = { id: 5, name: "Ylva", campaignId: null, data: { voidCorruption: 2 } };
  const alone = await releaseVoidCorruption(client, token, 5, STAGES);
  assert.equal(alone.isError, true);
  assert.match(alone.content[0].text, /in no campaign/);
  assert.deepEqual(posts, []);
});

test("a release the app refuses (not the campaign's DM) reaches the caller as an error", async () => {
  saved = { status: 404, body: { error: "Character not found, or you are not the DM of the campaign.", code: "notDmOrNotFound" } };
  await assert.rejects(releaseVoidCorruption(client, token, 5, STAGES), /API 404: .*not the DM of the campaign/);
});
