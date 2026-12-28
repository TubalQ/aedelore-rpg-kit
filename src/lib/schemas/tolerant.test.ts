import { describe, expect, it } from "vitest";
import {
  SessionDataSchema,
  newEncounter,
  newEnemy,
  newItem,
  newNpc,
  newPlace,
  newReadAloud,
  newSessionEquipment,
} from "./session";
import { CharacterDataSchema } from "./character";
import { readDataPatch, sanitizeDataPatch } from "./tolerant";

describe("SessionDataSchema reads bad stored values without throwing", () => {
  it("heals poisoned fields instead of failing the whole session", () => {
    const parsed = SessionDataSchema.parse({
      places: [{ name: "Thir", visited: "yes", notes: null, day: 3 }],
      npcs: ["not an object", { name: "Osric", status: "dead" }],
      encounters: [{ name: "Ambush", status: "defeated", enemies: [{ name: "Goblin", hp: "7" }] }],
      equipment: [{ name: "Ring", type: "ring", bonuses: ["+1 Intelligence", 5] }],
      sessionNotes: "oops",
    });
    expect(parsed.places[0]).toMatchObject({ name: "Thir", visited: false, notes: "", day: "3" });
    expect(parsed.npcs).toHaveLength(1);
    expect(parsed.npcs[0].status).toBe("unused");
    expect(parsed.encounters[0].status).toBe("completed");
    expect(parsed.encounters[0].enemies[0].hp).toBe(7);
    expect(parsed.equipment[0].type).toBe("misc");
    expect(parsed.equipment[0].bonuses).toEqual([{ stat: "Intelligence", value: 1 }]);
    expect(parsed.sessionNotes.summary).toBe("");
  });

  it("keeps the MCP enemy stats", () => {
    const parsed = SessionDataSchema.parse({
      encounters: [{ name: "E", enemies: [{ name: "Orc", hp: 9, role: "Warrior", dmg: "1d8", atkBonus: "+2" }] }],
    });
    expect(parsed.encounters[0].enemies[0]).toMatchObject({ role: "Warrior", dmg: "1d8", atkBonus: "+2" });
  });

  it("gives new entries the schema defaults", () => {
    expect(newEncounter().status).toBe("planned");
    expect(newSessionEquipment().visibleTo).toBe("dm");
    // Everything the DM creates in the web starts hidden from the players.
    for (const entry of [newEncounter(), newNpc(), newPlace(), newItem(), newReadAloud()]) expect(entry.visibleTo).toBe("dm");
    expect(newNpc({ visibleTo: "all" }).visibleTo).toBe("all");
    // What the MCP stores without a visibility still reads as shared with everyone.
    expect(SessionDataSchema.parse({ npcs: [{ name: "From the MCP" }] }).npcs[0].visibleTo).toBe("all");
    // A new card is a weapon; a stored card without a type stays misc.
    expect(newSessionEquipment().type).toBe("weapon");
    expect(newSessionEquipment({ type: "armor" }).type).toBe("armor");
    expect(SessionDataSchema.parse({ equipment: [{ name: "Old" }] }).equipment[0].type).toBe("misc");
  });
});

describe("CharacterDataSchema arrays are tolerant per element", () => {
  it("drops only the bad element", () => {
    const parsed = CharacterDataSchema.parse({
      relationships: [{ name: "Mira", relation: "Ally" }, { relation: "no name" }],
      dmEquipment: [{ name: "Axe", type: "axe" }],
    });
    expect(parsed.relationships.map((r) => r.name)).toEqual(["Mira"]);
    expect(parsed.dmEquipment[0].type).toBe("misc");
  });
});

describe("sanitizeDataPatch", () => {
  it("refuses unknown keys", () => {
    const result = sanitizeDataPatch(SessionDataSchema, { eventLog: [], event_log: [] });
    expect(result).toEqual({ ok: false, unknownKeys: ["event_log"], invalid: [] });
  });

  it("normalises values to their stored shape", () => {
    const result = sanitizeDataPatch(SessionDataSchema, { places: [{ name: "A", visited: "true" }] });
    expect(result.ok && (result.patch.places as Array<{ visited: boolean }>)[0].visited).toBe(true);
  });
});

// A write ran the read schema, so a bad value became its default
// and overwrote the stored one while the API answered 200. A write is now
// checked against the strict form of the same schema (writeSchema).
describe("sanitizeDataPatch refuses what the read would turn into a default", () => {
  const invalidFields = (schema: Parameters<typeof sanitizeDataPatch>[0], patch: Record<string, unknown>): string[] => {
    const result = sanitizeDataPatch(schema, patch);
    return result.ok ? [] : result.invalid.map((i) => i.field);
  };

  it("names the character field and stores nothing for it", () => {
    expect(invalidFields(CharacterDataSchema, { race: 42 })).toEqual(["race"]);
    expect(invalidFields(CharacterDataSchema, { hp: "abc" })).toEqual(["hp"]);
    expect(invalidFields(CharacterDataSchema, { hp: -5 })).toEqual(["hp"]);
    expect(invalidFields(CharacterDataSchema, { hp: 1.5 })).toEqual(["hp"]);
    expect(invalidFields(CharacterDataSchema, { equippedShield: { name: "Buckler", ac: "x" } })).toEqual(["equippedShield.ac"]);
    expect(invalidFields(CharacterDataSchema, { relationships: [{ name: "Mira" }, { name: "" }] })).toEqual(["relationships[1].name"]);
    // One bad attribute used to blank the whole map, the valid Strength with it.
    expect(invalidFields(CharacterDataSchema, { attributes: { Strength: 3, Dexterity: -1 } })).toEqual(["attributes.Dexterity"]);
    expect(invalidFields(CharacterDataSchema, { dmEquipment: [{ name: "Ring", rarity: "mythic" }] })).toEqual(["dmEquipment[0].rarity"]);
  });

  it("names the session field, down to the list element", () => {
    expect(invalidFields(SessionDataSchema, { npcs: [{ name: "Oda" }, "str", 7] })).toEqual(["npcs[1]", "npcs[2]"]);
    expect(invalidFields(SessionDataSchema, { encounters: [{ name: "Ambush", status: "defeated" }] })).toEqual(["encounters[0].status"]);
    expect(invalidFields(SessionDataSchema, { encounters: [{ name: "E", enemies: [{ name: "Orc", hp: "many" }] }] })).toEqual(["encounters[0].enemies[0].hp"]);
    expect(invalidFields(SessionDataSchema, { sessionNotes: "oops" })).toEqual(["sessionNotes"]);
    expect(invalidFields(SessionDataSchema, { items: [{ name: "Map", givenTo: 5 }] })).toEqual(["items[0].givenTo"]);
    expect(invalidFields(SessionDataSchema, { places: [{ name: "Kajen", stashId: "7" }] })).toEqual(["places[0].stashId"]);
  });

  it("keeps the conversions that keep the value, and the defaults of what is left out", () => {
    const character = sanitizeDataPatch(CharacterDataSchema, { hp: "7", attributes: { Strength: 3 }, dmEquipment: [{ name: "Ring", bonuses: ["+1 Intelligence"] }] });
    expect(character.ok && character.patch).toMatchObject({ hp: 7, attributes: { Strength: 3 }, dmEquipment: [{ name: "Ring", type: "misc", bonuses: [{ stat: "Intelligence", value: 1 }] }] });
    const session = sanitizeDataPatch(SessionDataSchema, {
      npcs: [{ name: "Oda", day: 3 }],
      items: [{ name: "Map", givenTo: "Arvid" }],
      encounters: [{ name: "E" }],
    });
    expect(session.ok && session.patch).toMatchObject({
      npcs: [{ name: "Oda", day: "3", status: "unused", visibleTo: "all", plannedLocationRef: null }],
      items: [{ name: "Map", givenTo: ["Arvid"], givenToRefs: [] }],
      encounters: [{ name: "E", status: "planned", enemies: [] }],
    });
  });

  it("takes back everything a read gives, so a client that saves what it read is never refused", () => {
    const messySession = {
      places: [{ name: "Thir", visited: "yes", notes: null, day: 3 }],
      npcs: ["not an object", { name: "Osric", status: "dead", plannedLocationRef: { id: "x" } }],
      encounters: [{ name: "Ambush", status: "defeated", enemies: [{ name: "Goblin", hp: "7", templateId: -1 }] }],
      items: [{ name: "Map", givenTo: ["Arvid", 4, "Arvid"], visibleToRefs: "bad" }],
      equipment: [{ name: "Ring", type: "ring", bonuses: ["+1 Intelligence", 5] }],
      sessionNotes: "oops",
    };
    const readSession = SessionDataSchema.parse(messySession);
    expect(sanitizeDataPatch(SessionDataSchema, readSession)).toMatchObject({ ok: true });
    const readCharacter = CharacterDataSchema.parse({ race: 42, hp: "abc", attributes: { A: -1 }, relationships: [{ name: "" }], equippedShield: { ac: "x" } });
    expect(sanitizeDataPatch(CharacterDataSchema, readCharacter)).toMatchObject({ ok: true });
    // A new card from the editor's factories.
    expect(sanitizeDataPatch(SessionDataSchema, { npcs: [newNpc()], places: [newPlace()], encounters: [{ ...newEncounter(), enemies: [newEnemy()] }], items: [newItem()], equipment: [newSessionEquipment()], readAloud: [newReadAloud()] })).toMatchObject({ ok: true });
  });

  // The shapes the MCP's add and update tools build (mcp/src/tools/session-content.ts,
  // session-state.ts mergeEnemies, characters/*.ts): a day as a number, givenTo as one
  // name or "", the tool's own `new` flag, bonuses parsed to {stat, value}.
  it("takes the cards and values the MCP tools send", () => {
    const session = {
      npcs: [{ name: "Oda", role: "Smith", day: 2, time: "noon", plannedLocation: "Kajen", visibleTo: ["Aria"], visibleToRefs: [{ id: 1, name: "Aria" }], new: true, actualLocation: "", status: "unused", notes: "" }],
      places: [{ name: "Kajen", description: "", day: 2, time: "noon", visibleTo: "all", visited: true }],
      encounters: [{ name: "Bridge", location: "Kajen", day: 2, time: "noon", status: "completed", notes: "", enemies: [{ name: "Orc", disposition: "enemy", hp: 0, maxHp: 9, notes: "", status: "fled", templateId: 4 }] }],
      items: [{ name: "Map", description: "", day: 2, time: "noon", plannedLocation: "Kajen", actualLocation: "", found: false, givenTo: "", notes: "", visibleTo: "all" }],
      equipment: [{ name: "Ring", type: "misc", rarity: "rare", bonuses: [{ stat: "Intelligence", value: 1 }], maxHp: 0, givenTo: "Aria", givenToRefs: [{ id: 1, name: "Aria" }], visibleTo: "dm" }],
      readAloud: [{ title: "T", text: "x", day: 2, time: "noon", linkedType: "place", linkedTo: "Kajen", read: false, visibleTo: "all" }],
      sessionNotes: { summary: "Went well" },
    };
    expect(sanitizeDataPatch(SessionDataSchema, session)).toMatchObject({ ok: true });
    const character = {
      hp: 12,
      worthiness: -3,
      gold: 40,
      relationships: [{ name: "Mira", relation: "", notes: "", archived: false }],
      equippedWeapons: [{ name: "Sword", damage: "1d8", bonus: "+1", range: "1", break: 2 }],
      equippedArmor: [{ name: "Helm", bodypart: "head", ac: 1, hp: 4, maxHp: 4, disadvantage: null }],
      equippedShield: { name: "Buckler", ac: 1, hp: 3, maxHp: 3, damage: "", disadvantage: null },
      wornItems: [{ name: "Ring", stashId: 4 }],
    };
    expect(sanitizeDataPatch(CharacterDataSchema, character)).toMatchObject({ ok: true });
  });

  it("reads a save's base like stored data, unknown keys dropped", () => {
    expect(readDataPatch(SessionDataSchema, { sessionNotes: "oops", event_log: [] })).toEqual({ sessionNotes: { summary: "", wentWell: "", improve: "", followUp: "" } });
  });
});

describe("player visibility", () => {
  it("a player without a character only sees entries shared with everyone", async () => {
    const { isVisibleTo, isGivenTo } = await import("./session");
    const mira = { id: 1, name: "Mira" };
    expect(isVisibleTo("all", [], null)).toBe(true);
    expect(isVisibleTo("", [], null)).toBe(false);
    expect(isVisibleTo("dm", [], null)).toBe(false);
    expect(isGivenTo([], [], null)).toBe(false);
    expect(isGivenTo([""], [], { id: 2, name: "" })).toBe(false);
    expect(isVisibleTo(["Mira"], [], mira)).toBe(true);
    expect(isGivenTo(["Mira"], [], mira)).toBe(true);
    // A list of holders, never a substring match.
    expect(isGivenTo(["Miranda"], [], mira)).toBe(false);
  });
});

describe("character refs", () => {
  it("keep objects with a positive integer id and a name, each id once", async () => {
    const { toCharacterRefs } = await import("./tolerant");
    expect(
      toCharacterRefs([{ id: 3, name: "Mira" }, { id: 3, name: "Again" }, { id: 0, name: "Zero" }, { id: 1.5, name: "x" }, { id: "4", name: "y" }, { id: 5 }, null, "Bo"]),
    ).toEqual([{ id: 3, name: "Mira" }]);
    expect(toCharacterRefs("Mira")).toEqual([]);
    expect(toCharacterRefs(undefined)).toEqual([]);
  });

  it("read as none on a row from before ids, so older rows parse as before", async () => {
    const { SessionItemSchema } = await import("./session");
    const item = SessionItemSchema.parse({ name: "Map", givenTo: "Arvid", visibleTo: ["Arvid"] });
    expect(item.givenToRefs).toEqual([]);
    expect(item.visibleToRefs).toEqual([]);
    expect(SessionItemSchema.parse({ name: "Map", visibleToRefs: "bad" }).visibleToRefs).toEqual([]);
  });
});

// A pack row is a loose object, and a save stores what the read
// gives, so a row's id and a key a newer release wrote survive a save.
describe("sanitizeDataPatch keeps a pack row's id and unknown keys", () => {
  it("stores the id and the unknown key as sent", () => {
    const row = { name: "Rope", description: "", quantity: 1, id: "0123456789ab", future: 1 };
    expect(sanitizeDataPatch(CharacterDataSchema, { inventory: [row] })).toEqual({ ok: true, patch: { inventory: [row] } });
  });

  it("refuses a malformed id as the invalid field, instead of storing it or dropping it", () => {
    const result = sanitizeDataPatch(CharacterDataSchema, { inventory: [{ name: "Rope", id: "XYZ" }] });
    expect(result.ok ? [] : result.invalid.map((i) => i.field)).toEqual(["inventory[0].id"]);
  });

  it("stores a row without an id as before", () => {
    expect(sanitizeDataPatch(CharacterDataSchema, { inventory: [{ name: "Rope", quantity: 2 }] })).toEqual({
      ok: true,
      patch: { inventory: [{ name: "Rope", description: "", quantity: 2 }] },
    });
  });

  it("a save's base read keeps the id too, so it equals the stored rows", () => {
    const row = { name: "Rope", description: "", quantity: 1, id: "0123456789ab" };
    expect(readDataPatch(CharacterDataSchema, { inventory: [row] })).toEqual({ inventory: [row] });
  });
});
