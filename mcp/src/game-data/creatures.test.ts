import { test } from "node:test";
import assert from "node:assert/strict";
import { asSlug, findCreatures, findTier, formatCreature, formatTierList, formatTiers, NO_CREATURES, readCreatures, type CreaturesData } from "./creatures.js";

// The creature lookup reads the bestiary's values from /api/game-data and
// turns them into the text the AI gets.

const low = { id: "low", labelSv: "Låg", labelEn: "Low", hp: { min: 6, max: 12 }, armorHp: { min: 0, max: 2 }, atk: 1, damage: { min: "1d4", max: "1d6" }, dodge: 1, parry: 1, toughness: 0 };
const dangerous = { ...low, id: "very_dangerous", labelSv: "Mycket farlig", labelEn: "Very dangerous", hp: { min: 45, max: 70 }, atk: 5 };
const catastrophic = { id: "catastrophic", labelEn: "Catastrophic", hp: null, armorHp: null, atk: null, damage: null, dodge: null, parry: null, toughness: null, note: "No HP cap." };
const rat = {
  slug: "giant-rat",
  name: "Giant Rat",
  tier: "low",
  swarmTier: "very_dangerous",
  hp: 7,
  armor: null,
  attacks: [{ name: "Bite", atk: 1, damage: "1d4", range: 1, note: "Disease." }],
  reactions: { dodge: 2, parry: 0, toughness: 0, block: null },
  traits: ["Swarms in sewers."],
  morale: "low",
  victory: null,
};
const raw = {
  wiki: { book: "bestiary", after: "Threat Level" },
  notes: ["Block only with a shield."],
  swarmSize: 6,
  tiers: [low, dangerous, catastrophic, { labelEn: "no id" }],
  morales: [{ id: "low", labelEn: "Low" }],
  creatures: [
    rat,
    { ...rat, slug: "rat-king", name: "Rat King", swarmTier: null, hp: 10 },
    { slug: "sea-horror", name: "Sea Horror", tier: "catastrophic", swarmTier: null, hp: null, armor: null, attacks: [], reactions: { dodge: 5, parry: 7, toughness: 5, block: 2 }, traits: [], morale: "low", victory: "Flee to shallow water." },
    { name: "No slug" },
    "junk",
  ],
};
const data: CreaturesData = readCreatures(raw);

test("reads the app's creatures and leaves out entries without id or slug", () => {
  assert.deepEqual(data.tiers.map((t) => t.id), ["low", "very_dangerous", "catastrophic"]);
  assert.deepEqual(data.creatures.map((c) => c.slug), ["giant-rat", "rat-king", "sea-horror"]);
  assert.deepEqual(data.notes, ["Block only with a shield."]);
});

test("an app without creatures gives none", () => {
  assert.deepEqual(readCreatures(undefined), NO_CREATURES);
  assert.deepEqual(readCreatures({ tiers: "x" }).tiers, []);
});

test("finds a creature by exact name or slug first, then by part of the name", () => {
  assert.deepEqual(findCreatures(data, "giant rat").map((c) => c.slug), ["giant-rat"]);
  assert.deepEqual(findCreatures(data, "RAT-KING").map((c) => c.slug), ["rat-king"]);
  assert.deepEqual(findCreatures(data, "rat").map((c) => c.slug), ["giant-rat", "rat-king"]);
  assert.deepEqual(findCreatures(data, "dragon"), []);
  assert.deepEqual(findCreatures(data, "  "), []);
});

test("finds a tier by id or by its English or Swedish name", () => {
  assert.equal(findTier(data, "very_dangerous")?.id, "very_dangerous");
  assert.equal(findTier(data, "Very dangerous")?.id, "very_dangerous");
  assert.equal(findTier(data, "mycket farlig")?.id, "very_dangerous");
  assert.equal(findTier(data, "legendary"), undefined);
});

test("a creature's stat row has every value, its tier's bands and its wiki page", () => {
  const out = formatCreature(data, data.creatures[0]);
  assert.match(out, /^# Giant Rat/);
  assert.match(out, /Tier: Low \(as a swarm of 6 or more: Very dangerous\) \| HP: 7 \| Armor: none \| Morale: Low/);
  assert.match(out, /Reactions: Dodge \+2, Parry \+0, Toughness \+0, Block none \(no shield\)/);
  assert.match(out, /- Bite: ATK \+1, damage 1d4, range 1\. Disease\./);
  assert.match(out, /- Swarms in sewers\./);
  assert.match(out, /Tier bands: HP 6-12 \| armor HP 0-2 \| ATK \+1 \| damage 1d4-1d6/);
  assert.match(out, /Wiki page: book "bestiary", page "giant-rat"/);
  assert.doesNotMatch(out, /Victory/);
});

test("a creature without HP cap shows its victory condition", () => {
  const out = formatCreature(data, data.creatures[2]);
  assert.match(out, /HP: no HP cap/);
  assert.match(out, /Attacks: none/);
  assert.match(out, /Block \+2/);
  assert.match(out, /Victory: Flee to shallow water\./);
  assert.match(out, /Tier bands: no HP cap \| No HP cap\./);
});

test("the swarm size is data: without it the swarm tier carries no number", () => {
  const unsized = readCreatures({ ...raw, swarmSize: "five" });
  assert.equal(unsized.swarmSize, null);
  assert.match(formatCreature(unsized, unsized.creatures[0]), /Tier: Low \(as a swarm: Very dangerous\)/);
  assert.match(formatTierList(unsized, unsized.tiers[1]), /\nAs a swarm:\n- Giant Rat/);
  assert.match(formatTiers(data), /Swarm size: a creature with a swarm tier takes it from 6 together\./);
  assert.doesNotMatch(formatTiers(unsized), /Swarm size/);
});

test("a tier lists its creatures and those that reach it as a swarm", () => {
  const out = formatTierList(data, data.tiers[1]);
  assert.match(out, /^# Very dangerous: 0 creatures/);
  assert.match(out, /As a swarm of 6 or more:\n- Giant Rat \[giant-rat\]: HP 7/);
  assert.match(formatTierList(data, data.tiers[0]), /- Giant Rat \[giant-rat\]: HP 7\n- Rat King \[rat-king\]: HP 10/);
});

test("without a query: the tiers with bands and counts, morale levels and rules", () => {
  const out = formatTiers(data);
  assert.match(out, /- Low \(low, 2 creatures\): HP 6-12/);
  assert.match(out, /- Catastrophic \(catastrophic, 1 creatures\): no HP cap/);
  assert.match(out, /Morale levels: Low/);
  assert.match(out, /Rules:\n- Block only with a shield\./);
});

test("a name as an address transliterates å, ä and ö after lowercasing, as the app's toSlug", () => {
  assert.equal(asSlug("Grottvätte"), "grottvatte");
  assert.equal(asSlug("ÅSKÖRN"), "askorn");
  assert.equal(asSlug("Blink Dog"), "blink-dog");
});

test("finds a creature by its Swedish name, exactly, without å, ä and ö, and by part of it", () => {
  const sv = readCreatures({
    ...raw,
    wiki: { ...raw.wiki, afterSv: "Hotnivå" },
    creatures: [{ ...rat, slug: "cave-sprite", name: "Cave Sprite", nameSv: "Grottvätte" }, rat],
  });
  assert.equal(sv.wiki.afterSv, "Hotnivå");
  assert.deepEqual(findCreatures(sv, "Grottvätte").map((c) => c.slug), ["cave-sprite"]);
  assert.deepEqual(findCreatures(sv, "grottvatte").map((c) => c.slug), ["cave-sprite"]);
  assert.deepEqual(findCreatures(sv, "vätte").map((c) => c.slug), ["cave-sprite"]);
  assert.match(formatCreature(sv, sv.creatures[0]), /^# Cave Sprite\nSwedish name: Grottvätte\n/);
  assert.doesNotMatch(formatCreature(sv, sv.creatures[1]), /Swedish name/);
});

test("an English name wins over another creature's Swedish name", () => {
  const sv = readCreatures({ ...raw, creatures: [{ ...rat, slug: "a", name: "Alpha", nameSv: "Rat" }, { ...rat, slug: "rat", name: "Rat" }] });
  assert.deepEqual(findCreatures(sv, "rat").map((c) => c.slug), ["rat"]);
});
