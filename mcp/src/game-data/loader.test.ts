import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { getGameData, loadGameData, readPotions, readRules, refreshGameData, voidStages, voidStageTexts } from "./loader.js";

// The loader had no tests. It must never swap a good cache for a partial
// payload, must keep the cache when a refresh fails, and must wait for an app
// that is still starting at boot.

const realFetch = globalThis.fetch;
let gameDataAnswers: Array<() => Response>;
let gameDataCalls = 0;

function full(shield: string): Record<string, unknown> {
  return {
    weapons: { weapons: [] },
    armor: { armor: [], shields: [{ name: shield }], bodyParts: ["head"], wearSlots: [{ name: "ring", limit: 2 }] },
    spells: {},
    races: { names: [] },
    classes: { names: [] },
    religions: { names: [] },
  };
}

const json = (body: unknown, status = 200) => () =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

before(() => {
  globalThis.fetch = async (input: string | URL | Request): Promise<Response> => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (url.endsWith("/api/contracts")) return new Response("{}", { status: 404 });
    gameDataCalls += 1;
    const next = gameDataAnswers.shift();
    if (!next) throw new Error("test: no answer queued");
    return next();
  };
});

after(() => {
  globalThis.fetch = realFetch;
});

const shieldName = (): unknown => getGameData().shields[0]?.name;

// One test, in order: the cache is module state shared by every step.
test("boot waits for the app, a partial or failed refresh keeps the cache, a good one replaces it", async () => {
  assert.throws(() => getGameData(), /not loaded/);

  // Boot: the app first answers with a payload missing armor.armor (as while
  // it starts); that is retried after a pause, the second answer is used.
  gameDataAnswers = [json({ ...full("x"), armor: {} }), json(full("Buckler"))];
  await loadGameData();
  assert.equal(gameDataCalls, 2);
  assert.equal(shieldName(), "Buckler");
  assert.deepEqual(getGameData().armor.wearSlots, [{ name: "ring", limit: 2 }]);

  gameDataAnswers = [json({ weapons: { weapons: [] } })];
  await refreshGameData();
  assert.equal(shieldName(), "Buckler", "a partial payload is not used");

  gameDataAnswers = [json({ error: "down" }, 500)];
  await refreshGameData();
  assert.equal(shieldName(), "Buckler", "a failed refresh keeps the cache");

  gameDataAnswers = [() => { throw new TypeError("fetch failed"); }];
  await refreshGameData();
  assert.equal(shieldName(), "Buckler", "a network error keeps the cache");

  gameDataAnswers = [json(full("Tower Shield"))];
  await refreshGameData();
  assert.equal(shieldName(), "Tower Shield");
  // An app from before the Void corruption stages: no meter.
  assert.deepEqual(getGameData().voidCorruption, { stages: [], texts: {} });
  // Nor potions or rules: empty values.
  assert.deepEqual(getGameData().potions, []);
  assert.deepEqual(getGameData().rules, { rest: { dmReleasesLong: false, shortNote: "", longNote: "" }, steal: { bagOpenMinutes: null } });
});

test("Void corruption stages: none from an odd payload, and a stage keeps its place with a field missing", () => {
  assert.deepEqual(voidStages(undefined), []);
  assert.deepEqual(voidStages({ stages: "x" }), []);
  assert.deepEqual(voidStageTexts({ stages: [], texts: { es: { Price: "Precio", Boon: 3, Ability: "" }, de: null } }), { es: { Price: "Precio" }, de: {} });
  const stages = voidStages({
    stages: [
      { name: "First Shade", boon: "+2 Insight", bonuses: ["+2 Insight", 3, ""], ability: "Hear doubts", abilityName: "Inner Sight", description: "", price: "Flames flicker", labelEn: "First Shade" },
      { name: 7 },
      { name: "Last Shade", boon: "", ability: "", abilityName: "", description: "", price: "The DM takes over", gmTakesOver: true },
    ],
  });
  assert.deepEqual(stages.map((s) => s.name), ["First Shade", "Stage 2", "Last Shade"]);
  assert.equal(stages[1].price, "");
  assert.equal(stages[0].boon, "+2 Insight");
  assert.deepEqual(stages.map((s) => s.bonuses), [["+2 Insight"], [], []]);
  assert.deepEqual(stages.map((s) => s.gmTakesOver), [false, false, true]);
});

test("potions keep the fields the tools read, their use block too; one without an id is left out", () => {
  assert.deepEqual(readPotions(undefined), []);
  assert.deepEqual(
    readPotions({
      potions: [
        { id: "healing-potion", name: "Healing Potion", labelSv: "Läkedryck", effect: "Heals.", start: 1, max: 3, cost: "3 sp", use: { hpDice: " 1D10 ", arcana: 1.5 } },
        { id: "arcane", name: "Arcane", labelEn: "Mana Tonic", effect: "", onlyClasses: ["Wizard", 4], max: 0 },
        { name: "No id" },
      ],
    }),
    [
      { id: "healing-potion", name: "Healing Potion", labelEn: undefined, effect: "Heals.", onlyClasses: [], max: 3, use: { hpDice: "1D10", arcana: 0 } },
      { id: "arcane", name: "Arcane", labelEn: "Mana Tonic", effect: "", onlyClasses: ["Wizard"], max: 0, use: { hpDice: "", arcana: 0 } },
    ],
  );
});

test("the rules give the rest release, the rest notes and the bag's minutes; what is missing reads as off", () => {
  assert.deepEqual(readRules({ rest: { dmReleasesLong: true, short: { note: "Catch breath." }, long: { note: "Eat." } }, steal: { bagOpenMinutes: 5 } }), {
    rest: { dmReleasesLong: true, shortNote: "Catch breath.", longNote: "Eat." },
    steal: { bagOpenMinutes: 5 },
  });
  assert.deepEqual(readRules({ rest: { dmReleasesLong: "yes" }, steal: { bagOpenMinutes: -1 } }), {
    rest: { dmReleasesLong: false, shortNote: "", longNote: "" },
    steal: { bagOpenMinutes: null },
  });
});
