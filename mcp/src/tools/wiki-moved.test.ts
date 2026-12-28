import { TokenRef } from "../auth/token-ref.js";
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { createMcpServer } from "../server/mcp-factory.js";
import { loadGameData } from "../game-data/loader.js";
import { asSlug } from "../game-data/creatures.js";
import { wikiHtmlToText } from "./wiki-text.js";
import { runOp } from "./safe-tool.js";

// A wiki page or creature asked for by an old address: the app answers the old
// address with the page where it is now (fetch has followed its 308), and the
// tools say that the name changed. Game tables in a page are filled in.

const realFetch = globalThis.fetch;
const creature = {
  slug: "ash-hound",
  name: "Ash Hound",
  tier: "low",
  swarmTier: null,
  hp: 12,
  armor: null,
  attacks: [],
  reactions: { dodge: 2, parry: 3, toughness: 1, block: null },
  traits: [],
  morale: "low",
  victory: null,
};
const gameData = {
  weapons: { weapons: [] },
  armor: { armor: [], shields: [], bodyParts: [] },
  spells: {},
  races: { names: [] },
  classes: { names: [] },
  religions: { names: [] },
  voidCorruption: {
    stages: [
      {
        name: "First Shade",
        labelEn: "First Shade",
        labelSv: "Första skuggan",
        description: "Thoughts from nowhere.",
        descriptionSv: "Tankar från ingenstans.",
        boon: "+2 Insight.",
        boonSv: "+2 Insikt.",
        abilityName: "Inner Sight",
        ability: "One question.",
        price: "Flames flicker.",
        priceSv: "Lågor fladdrar.",
      },
    ],
  },
  creatures: { wiki: { book: "bestiary", after: "Threat Level" }, notes: [], tiers: [{ id: "low", labelEn: "Low", hp: null, armorHp: null, atk: null, damage: null, dodge: null, parry: null, toughness: null }], morales: [], creatures: [creature] },
};
const page = { id: 7, slug: "ash-hound", title: "Ash Hound", tags: [], content: "<p>Ash hounds are cruel.</p>", lang: "en" };
const pageSv = { ...page, title: "Askhund", content: "<p>Askhundar är grymma.</p>", lang: "sv" };
const pageEs = { ...page, title: "Sabueso de ceniza", content: "<p>Son crueles.</p>", lang: "es" };
const englishOnly = { id: 8, slug: "dire-wolf", title: "Dire Wolf", tags: [], content: '<p>Big.</p><div data-game-table="void-stages"></div>', lang: "en" };

before(async () => {
  globalThis.fetch = async (input: string | URL | Request): Promise<Response> => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
    if (url.endsWith("/api/game-data")) return json(gameData);
    // ?lang=sv: the Swedish version where the page has one (the app's own rule).
    if (url.endsWith("/api/wiki/books/bestiary/pages/ash-hound?lang=sv") || url.endsWith("/api/wiki/books/bestiary/pages/askhund?lang=sv")) return json(pageSv);
    if (url.endsWith("/api/wiki/books/bestiary/pages/dire-wolf?lang=sv") || url.endsWith("/api/wiki/books/bestiary/pages/dire-wolf")) return json(englishOnly);
    // A Spanish word finds the page only in a search in Spanish (the app's own rule).
    if (url.includes("/api/wiki/search?q=Sabueso")) return json(new URL(url).searchParams.get("lang") === "es" ? [{ ...pageEs, bookId: 3, summary: "Son crueles." }] : []);
    if (url.endsWith("/api/wiki/books/bestiary?lang=es")) return json({ slug: "bestiary", title: "Bestiario", chapters: [], pages: [pageEs] });
    if (url.endsWith("/api/wiki")) return json([{ id: 3, slug: "bestiary", title: "Bestiary" }]);
    if (url.endsWith("/pages/ash-hound?lang=es")) return json(pageEs);
    if (url.endsWith("/pages/dire-wolf?lang=es")) return json(englishOnly);
    // The old and the new address give the same page (the old one through the app's 308).
    if (url.endsWith("/api/wiki/books/bestiary/pages/ember-hound") || url.endsWith("/api/wiki/books/bestiary/pages/ash-hound")) return json(page);
    return new Response(JSON.stringify({ error: "Not found" }), { status: 404 });
  };
  await loadGameData();
});

after(() => {
  globalThis.fetch = realFetch;
});

const fullServer = () => createMcpServer({ apiUrl: "http://127.0.0.1:9", token: new TokenRef("t", 0, "u"), userId: "u", isAdmin: false, profile: "full" });
/** An operation the server has but offers under no name of its own (search_wiki). */
const op = async (name: string, args: Record<string, unknown>): Promise<string> => (await runOp(fullServer(), name, args)).content.map((c) => c.text).join("");

async function call(name: string, args: Record<string, unknown>): Promise<string> {
  const server = fullServer();
  const [a, b] = InMemoryTransport.createLinkedPair();
  await server.connect(a);
  const client = new Client({ name: "test", version: "1" });
  await client.connect(b);
  const r = await client.callTool({ name, arguments: args });
  return (r.content as { text: string }[]).map((x) => x.text).join("");
}

test("read_wiki_page on another address names the page's own address", async () => {
  const moved = await call("read_wiki_page", { book_slug: "bestiary", page_slug: "ember-hound" });
  assert.match(moved, /^# Ash Hound\nNote: "bestiary\/ember-hound" is another address of this page; its own address is "bestiary\/ash-hound" \(Ash Hound\)\. Use that address\./);
  assert.match(moved, /Ash hounds are cruel\./);
  const current = await call("read_wiki_page", { book_slug: "bestiary", page_slug: "ash-hound" });
  assert.doesNotMatch(current, /another address/);
  assert.match(await call("read_wiki_page", { book_slug: "bestiary", page_slug: "nothing" }), /Page "nothing" not found/);
});

test("get_creature finds a creature by the name it had before", async () => {
  const r = await call("get_creature", { name: "Ember Hound" });
  assert.match(r, /^"Ember Hound" is now called Ash Hound\.\n\n# Ash Hound\n/);
  assert.match(await call("get_creature", { name: "Ash Hound" }), /^# Ash Hound\n/);
  assert.match(await call("get_creature", { name: "dragon" }), /No creature named "dragon"/);
});

test("a name as a wiki address", () => {
  assert.equal(asSlug("Stone Giant"), "stone-giant");
  assert.equal(asSlug("  Jack-o'-Lantern "), "jack-o-lantern");
});

test("a game table placeholder becomes the game data's text", () => {
  const out = wikiHtmlToText('<h2>7.4 Void Corruption</h2><p>Only the DM moves it.</p><div data-game-table="void-stages"></div><p>After.</p>');
  assert.match(out, /Only the DM moves it\.\nA meter on the character sheet from 0 \(no stage\) to 1/);
  assert.match(out, /\n#### 1\. First Shade\nThoughts from nowhere\.\nBoon: \+2 Insight\./);
  assert.match(out, /After\.$/);
  assert.equal(wikiHtmlToText('<div data-game-table="unknown"></div><p>x</p>'), "x");
  // Inside a box or list the app shows nothing there, and neither does the MCP.
  assert.equal(wikiHtmlToText('<blockquote><p>Box.</p><div data-game-table="void-stages"></div></blockquote><p>x</p>'), "Box.\n\nx");
});

test("a game table in Swedish uses the stages' Swedish texts and the English where a stage has none", () => {
  const out = wikiHtmlToText('<p>Bara spelledaren.</p><div data-game-table="void-stages"></div>', "sv");
  assert.match(out, /Bara spelledaren\.\nEn mätare på rollformuläret från 0 \(inget stadium\) till 1/);
  assert.match(out, /\n#### 1\. Första skuggan\nTankar från ingenstans\.\nGåva: \+2 Insikt\.\nVoid-förmåga: Inner Sight: One question\.\nPris: Lågor fladdrar\.$/);
  assert.doesNotMatch(out, /Boon:|Price:|First Shade/);
});

test("read_wiki_page with lang sv asks for the Swedish version and marks a page that has none", async () => {
  const sv = await call("read_wiki_page", { book_slug: "bestiary", page_slug: "ash-hound", lang: "sv" });
  assert.match(sv, /^# Askhund\n/);
  assert.match(sv, /Askhundar är grymma\./);
  // The Swedish name as an address: the page's own address is named, in Swedish.
  const byName = await call("read_wiki_page", { book_slug: "bestiary", page_slug: "askhund", lang: "sv" });
  assert.match(byName, /^# Askhund\nNote: "bestiary\/askhund" is another address of this page; its own address is "bestiary\/ash-hound"/);
  const wolf = await call("read_wiki_page", { book_slug: "bestiary", page_slug: "dire-wolf", lang: "sv" });
  assert.match(wolf, /^# Dire Wolf \(English only\)\n/);
  // The game tables follow the language asked for, as the API's own tables do.
  assert.match(wolf, /#### 1\. Första skuggan\n/);
  assert.match(await call("read_wiki_page", { book_slug: "bestiary", page_slug: "dire-wolf" }), /#### 1\. First Shade\n/);
  // English (the default) is never marked.
  assert.match(await call("read_wiki_page", { book_slug: "bestiary", page_slug: "dire-wolf" }), /^# Dire Wolf\n/);
});

test("read_wiki_page takes a further language, and says when the page has no version in it", async () => {
  assert.match(await call("read_wiki_page", { book_slug: "bestiary", page_slug: "ash-hound", lang: "es" }), /^# Sabueso de ceniza\n+Son crueles\./);
  const wolf = await call("read_wiki_page", { book_slug: "bestiary", page_slug: "dire-wolf", lang: "es" });
  assert.match(wolf, /^# Dire Wolf \(English only\)\n/);
  // Never Swedish where a language has no words of its own.
  assert.match(wolf, /#### 1\. First Shade\n/);
});

test("a page is found by its name in a further language when the search asks for that language", async () => {
  assert.match(await op("search_wiki", { query: "Sabueso de ceniza", lang: "es" }), /\*\*Sabueso de ceniza\*\* \[ash-hound\]\nSon crueles\./);
  assert.match(await op("search_wiki", { query: "Sabueso de ceniza" }), /^No wiki results/);
  assert.match(await call("get_world_lore", { topic: "Sabueso de ceniza", lang: "es" }), /## Sabueso de ceniza -- read_wiki_page\("bestiary", "ash-hound"\)\nSon crueles\./);
  assert.match(await call("get_world_lore", { topic: "bestiary", lang: "es" }), /^# Bestiario [^]*Sabueso de ceniza \[ash-hound\]/);
});
