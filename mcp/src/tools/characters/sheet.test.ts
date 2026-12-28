import { test } from "node:test";
import assert from "node:assert/strict";
import { packQuantity, renderCharacterSheet, renderDmEquipment, renderLongRest, renderOwnPack, renderPotions, renderVoidCorruption, voidStep, weaponStats } from "./sheet.js";

const SLOTS = [
  { name: "necklace", limit: 1 },
  { name: "ring", limit: 2 },
  { name: "trinket", limit: 1 },
];

// The sheet listed DM equipment by name and type only, so the model
// could not tell which ring was worn or whether its bonus counted.
test("worn misc pieces show their sort, bonuses and whether they count, with a count per sort", () => {
  const dm = [
    { name: "Ring A", type: "misc", wearSlot: "ring", stashId: 11, bonuses: [{ stat: "Strength", value: 1 }] },
    { name: "Ring B", type: "misc", wearSlot: "ring", bonuses: [{ stat: "Agility", value: 2 }] },
    { name: "Ring C", type: "misc", wearSlot: "ring", bonuses: [{ stat: "Wisdom", value: 1 }] },
    { name: "Lucky Stone", type: "misc", bonuses: [] },
    { name: "Old Sword", type: "weapon", bonuses: [{ stat: "Strength", value: -1 }] },
  ];
  const lines = renderDmEquipment(dm, [{ name: "Renamed", stashId: 11 }, { name: "Ring B" }], SLOTS);
  assert.deepEqual(lines, [
    "**DM Equipment:**",
    "- Ring A [stash_id: 11] (misc, ring, worn): +1 Strength",
    "- Ring B (misc, ring, worn): +2 Agility",
    "- Ring C (misc, ring, not worn): +1 Wisdom",
    "- Lucky Stone (misc, trinket, not worn)",
    "- Old Sword (weapon): -1 Strength",
    "**Worn:** necklace 0/1, ring 2/2, trinket 0/1. A misc piece gives its bonuses only while worn, up to the limit of its sort, in the order it was put on.",
  ]);
});

test("a worn piece past the limit of its sort is marked as giving no bonus", () => {
  const dm = [
    { name: "Ring A", type: "misc", wearSlot: "ring" },
    { name: "Ring B", type: "misc", wearSlot: "ring" },
    { name: "Ring C", type: "misc", wearSlot: "ring" },
  ];
  const lines = renderDmEquipment(dm, [{ name: "Ring C" }, { name: "Ring A" }, { name: "Ring B" }], SLOTS);
  assert.equal(lines[1], "- Ring A (misc, ring, worn)");
  assert.equal(lines[2], "- Ring B (misc, ring, worn, over the ring limit: no bonus)");
  assert.equal(lines[3], "- Ring C (misc, ring, worn)");
  assert.match(lines[4], /ring 3\/2/);
});

test("a worn reference to a weapon, or to nothing, wears nothing", () => {
  const dm = [{ name: "Old Sword", type: "weapon", stashId: 5 }, { name: "Ring A", type: "misc", wearSlot: "ring" }];
  const lines = renderDmEquipment(dm, [{ name: "Old Sword", stashId: 5 }, { name: "Gone" }], SLOTS);
  assert.equal(lines[2], "- Ring A (misc, ring, not worn)");
  assert.match(lines[3], /ring 0\/2/);
});

test("the full sheet includes the worn status", () => {
  const sheet = renderCharacterSheet(
    { id: 1, name: "Bo", data: { dmEquipment: [{ name: "Ring A", type: "misc", wearSlot: "ring" }], wornItems: [{ name: "Ring A" }] } },
    SLOTS,
    [],
  );
  // The player's sheet: the DM's name for the piece is framed.
  assert.match(sheet, /- <<dm-text field="dmEquipment\.name">>Ring A<<\/dm-text>> \(misc, ring, worn\)/);
  assert.match(sheet, /\*\*Worn:\*\* necklace 0\/1, ring 1\/2/);
  assert.doesNotMatch(sheet, /Void corruption/, "a system without stages has no meter");
});

// The sheet shows the Void corruption step, the stage's boon, Void ability and
// price, and from the stage where the DM takes over, that the DM plays it.
const STAGES = [
  { name: "First Shade", labelEn: "First Shade", description: "", boon: "+2 Insight.", abilityName: "Inner Sight", ability: "Ask one question.", price: "Flames flicker." },
  { name: "Second Shade", description: "", boon: "", abilityName: "", ability: "+3 once.", price: "Resist DC 13." },
  { name: "Last Shade", description: "", boon: "All earlier abilities.", abilityName: "Gateway", ability: "Void entities pass.", price: "The DM takes over.", gmTakesOver: true },
];

test("the Void corruption line names the stage, its boon, its Void ability and its price", () => {
  assert.deepEqual(renderVoidCorruption(0, STAGES), ["**Void corruption:** 0/3 (no stage)"]);
  assert.deepEqual(renderVoidCorruption(1, STAGES), [
    "**Void corruption:** 1/3, First Shade. Boon: +2 Insight. Void ability: Inner Sight: Ask one question. Price: Flames flicker.",
  ]);
  assert.deepEqual(renderVoidCorruption(2, STAGES), ["**Void corruption:** 2/3, Second Shade. Void ability: +3 once. Price: Resist DC 13."]);
  assert.deepEqual(renderVoidCorruption(5, []), []);
});

test("from the stage where the DM takes over, the sheet says the DM plays the character", () => {
  const lines = renderVoidCorruption(3, STAGES);
  assert.equal(lines.length, 2);
  assert.match(lines[1], /The DM has taken over this character/);
  const sheet = renderCharacterSheet({ id: 2, name: "Ylva", data: { voidCorruption: 3 } }, SLOTS, STAGES);
  assert.match(sheet, /\*\*Void corruption:\*\* 3\/3, Last Shade/);
  assert.match(sheet, /The DM has taken over this character/);
});

// The stages' stat bonuses count into the stats in the app, cumulatively;
// the sheet lists the ones the step has, and the stage list each stage's own.
test("the Void corruption line lists the stat bonuses of every stage up to the step", async () => {
  const { renderVoidStages } = await import("./sheet.js");
  const withBonuses = [
    { ...STAGES[0], bonuses: ["+2 Insight"] },
    { ...STAGES[1], bonuses: ["+2 Grit"] },
    { ...STAGES[2], bonuses: [] },
  ];
  assert.equal(renderVoidCorruption(0, withBonuses).length, 1);
  assert.match(renderVoidCorruption(1, withBonuses)[1], /Void stat bonuses.*: \+2 Insight$/);
  const last = renderVoidCorruption(3, withBonuses);
  assert.match(last[1], /stages 1 to 3, already counted into the stats.*: \+2 Insight, \+2 Grit$/);
  assert.match(last[2], /The DM has taken over/);
  const list = renderVoidStages(withBonuses);
  assert.match(list, /Stat bonuses \(counted into the stats from this step on\): \+2 Grit/);
  assert.doesNotMatch(list, /Stat bonuses[^\n]*: $/m);
  // In a further language a stage's texts are found by the English ones; what has none stays English.
  const [first, second] = [STAGES[0].labelEn ?? STAGES[0].name, STAGES[1].labelEn ?? STAGES[1].name];
  const es = renderVoidStages(withBonuses, "es", { es: { [first]: "El susurro" } });
  assert.match(es, /^## 1\. El susurro$/m);
  assert.ok(es.includes(`## 2. ${second}`));
  assert.equal(renderVoidStages(withBonuses, "en", { es: { [first]: "El susurro" } }), list);
});

test("a stored step reads as the app reads it: broken is 0, above the stages is the last", () => {
  assert.equal(voidStep(undefined, STAGES), 0);
  assert.equal(voidStep("x", STAGES), 0);
  assert.equal(voidStep(-1, STAGES), 0);
  assert.equal(voidStep(9, STAGES), 3);
  assert.equal(voidStep(2, STAGES), 2);
});

// An older worn entry can carry the DM copy's name with the
// " (DM)" suffix; the app matches it to the item without the suffix.
test("an older worn entry named with the DM copy suffix matches the item", () => {
  const dm = [{ name: "Ring A", type: "misc", wearSlot: "ring", bonuses: [{ stat: "Strength", value: 1 }] }];
  const lines = renderDmEquipment(dm, [{ name: "Ring A (DM)" }], SLOTS);
  assert.equal(lines[1], "- Ring A (misc, ring, worn): +1 Strength");
  assert.match(lines[2] ?? "", /ring 1\/2/);
});

test("a weapon's text leaves out the values that are empty", () => {
  assert.equal(weaponStats({ bonus: "+1", damage: "1d6", range: "1", break: 0 }), "ATK:+1 DMG:1d6 RNG:1 BRK:0");
  assert.equal(weaponStats({ bonus: "", damage: "1d6", range: " ", break: 2 }), "DMG:1d6 BRK:2");
  assert.equal(weaponStats({ bonus: "+2", damage: "" }), "ATK:+2");
  assert.equal(weaponStats({}), "");
  // A bonus stored without a sign gets one, as in the app; a sign already there stays.
  assert.equal(weaponStats({ bonus: "2", damage: "1d8" }), "ATK:+2 DMG:1d8");
  assert.equal(weaponStats({ bonus: " -1 " }), "ATK:-1");
});

test("the sheet lists a weapon without empty values, and without brackets when it has none", () => {
  const sheet = renderCharacterSheet(
    {
      id: 3,
      name: "Ulf",
      data: {
        equippedWeapons: [
          { name: "Test Blade", damage: "1d6", bonus: "", range: "1", break: 1 },
          { name: "Bare Stick", damage: "", bonus: "" },
        ],
      },
    },
    SLOTS,
    [],
  );
  assert.match(sheet, /\*\*Weapon 1:\*\* <<player-text field="weapon\.name">>Test Blade<<\/player-text>> \(DMG:1d6 RNG:1 BRK:1\)\n/);
  assert.match(sheet, /\*\*Weapon 2:\*\* <<player-text field="weapon\.name">>Bare Stick<<\/player-text>>\n/);
});

// The player's own pack is on the sheet, after the DM's quest items and
// equipment, with each stack's size. Its words are the player's, framed.
test("the own pack lists each row with its quantity and description, framed as the player's words", () => {
  assert.deepEqual(
    renderOwnPack([
      { name: "Rope", description: "Fifty feet", quantity: 2 },
      { name: " Torch ", quantity: 5 },
      { name: "", quantity: 3 },
      "broken",
      { name: "Coin", quantity: 0 },
    ]),
    [
      "**Own pack:**",
      '- <<player-text field="inventory.name">>Rope<</player-text>> x2: <<player-text field="inventory.description">>Fifty feet<</player-text>>',
      '- <<player-text field="inventory.name">>Torch<</player-text>> x5',
      '- <<player-text field="inventory.name">>Coin<</player-text>> x1',
    ],
  );
  assert.deepEqual(renderOwnPack(undefined), []);
  assert.deepEqual(renderOwnPack([]), []);
});

test("a stack's size reads as the app reads it: a whole number from 1 to 9999, else 1", () => {
  assert.equal(packQuantity(3), 3);
  assert.equal(packQuantity("4"), 4);
  assert.equal(packQuantity(0), 1);
  assert.equal(packQuantity(1.5), 1);
  assert.equal(packQuantity(10000), 1);
  assert.equal(packQuantity(undefined), 1);
});

test("the full sheet shows the own pack after the DM equipment, and nothing when it is empty", () => {
  const sheet = renderCharacterSheet(
    {
      id: 4,
      name: "Siv",
      data: {
        dmEquipment: [{ name: "Ring A", type: "misc", wearSlot: "ring" }],
        inventory: [{ name: "Rope", description: "", quantity: 1 }],
        background: "Born at sea.",
      },
    },
    SLOTS,
    [],
  );
  const pack = sheet.indexOf("**Own pack:**");
  assert.ok(pack > sheet.indexOf("**DM Equipment:**"), sheet);
  assert.ok(pack < sheet.indexOf("**Background / notes:**"), sheet);
  assert.match(sheet, /- <<player-text field="inventory\.name">>Rope<<\/player-text>> x1\n/);
  assert.doesNotMatch(renderCharacterSheet({ id: 5, name: "Tor", data: { inventory: [] } }, SLOTS, []), /Own pack/);
});

// A give, a theft and a sale name a pack row by its row_id, so the sheet
// shows it, and says which rows never move.
test("the own pack shows each row's row_id and marks free picks and starting gear", () => {
  assert.deepEqual(
    renderOwnPack([
      { id: "aaaaaaaaaaa1", name: "Rope", quantity: 2 },
      { id: "aaaaaaaaaaa2", name: "Club", quantity: 1, free: true },
      { id: "aaaaaaaaaaa3", name: "Cap", quantity: 1, starting: true },
      { id: "not-an-id", name: "Torch", quantity: 1 },
    ]),
    [
      "**Own pack:**",
      '- <<player-text field="inventory.name">>Rope<</player-text>> x2 [row_id: aaaaaaaaaaa1]',
      '- <<player-text field="inventory.name">>Club<</player-text>> x1 [row_id: aaaaaaaaaaa2] (free pick: cannot be given, stolen or sold)',
      '- <<player-text field="inventory.name">>Cap<</player-text>> x1 [row_id: aaaaaaaaaaa3] (starting gear)',
      '- <<player-text field="inventory.name">>Torch<</player-text>> x1',
    ],
  );
});

const POTIONS = [
  { id: "healing-potion", name: "Healing Potion", effect: "Heals.", onlyClasses: [], max: 3 },
  { id: "mana-tonic", name: "Mana Tonic", labelEn: "Mana Tonic", effect: "Arcana.", onlyClasses: ["Wizard"], max: 2 },
];

test("the potions line lists the class's potions and any held, and an unknown id by its id", () => {
  assert.deepEqual(renderPotions("Fighter", { "healing-potion": 1 }, POTIONS), ["**Potions:** Healing Potion 1/3"]);
  assert.deepEqual(renderPotions("Wizard", {}, POTIONS), ["**Potions:** Healing Potion 0/3, Mana Tonic 0/2"]);
  assert.deepEqual(renderPotions("Fighter", { "mana-tonic": 1, "old-brew": 2 }, POTIONS), ["**Potions:** Healing Potion 0/3, Mana Tonic 1/2, old-brew 2"]);
  assert.deepEqual(renderPotions("Fighter", {}, []), []);
});

const RELEASING = { rest: { dmReleasesLong: true, shortNote: "", longNote: "" }, steal: { bagOpenMinutes: null } };

test("the long-rest line says whether the DM has released it, in a campaign only, and not to the DM", () => {
  assert.deepEqual(renderLongRest({ campaignId: 7, data: { longRestReleasedIn: 7 } }, RELEASING), ["**Long rest:** released by the DM (rest action long)."]);
  assert.match(renderLongRest({ campaignId: 7, data: { longRestReleasedIn: 6 } }, RELEASING)[0], /waiting for the DM/);
  assert.deepEqual(renderLongRest({ campaignId: null, data: {} }, RELEASING), []);
  assert.deepEqual(renderLongRest({ campaignId: 7, viewerRunsCampaign: true, data: {} }, RELEASING), []);
  assert.deepEqual(renderLongRest({ campaignId: 7, data: {} }, { ...RELEASING, rest: { ...RELEASING.rest, dmReleasesLong: false } }), []);
});

test("the full sheet shows the potions, the long rest and the stash ids of quest items and DM equipment", () => {
  const sheet = renderCharacterSheet(
    {
      id: 6,
      name: "Siv",
      campaignId: 7,
      data: {
        class: "Fighter",
        potions: { "healing-potion": 2 },
        questItems: [{ name: "Map", stashId: 5 }],
        dmEquipment: [{ name: "Frost Blade", type: "weapon", stashId: 9 }],
      },
    },
    SLOTS,
    [],
    { potions: POTIONS, rules: RELEASING },
  );
  assert.match(sheet, /\*\*Potions:\*\* Healing Potion 2\/3\n\*\*Long rest:\*\* waiting for the DM/);
  assert.match(sheet, /Map<<\/dm-text>> \[stash_id: 5\]/);
  assert.match(sheet, /Frost Blade<<\/dm-text>> \[stash_id: 9\] \(weapon\)/);
});
