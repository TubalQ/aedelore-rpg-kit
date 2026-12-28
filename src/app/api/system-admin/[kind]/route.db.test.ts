import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { DEFAULT_SYSTEM } from "@/systems";

// A save in /system-admin that renames or removes a race, class,
// religion, spell or weapon that live characters (or, for a weapon, stash
// equipment and session cards) still use by name is refused with a code, the
// names and the counts, and nothing is written. The same goes for armor
// pieces, shields, body parts, sorts of worn equipment, attributes, skills
// and transform forms, where a character in the trash counts too. Same setup
// as the other *.db.test.ts files: an empty throwaway database with the
// schema.

vi.mock("@/lib/auth/api-auth", () => ({
  apiAuth: async () => ({ user: { id: "admin", isAdmin: true } }),
  sessionAuth: async () => null,
}));

const url = process.env.TEST_DATABASE_URL;
const SYSTEM = process.env.NEXT_PUBLIC_ACTIVE_SYSTEM ?? DEFAULT_SYSTEM;

const equipment = { weapon: "", food: "", gold: 0, worthiness: 0, hp: 0 };
const race = (name: string) => ({ name, bonuses: [], startingEquipment: equipment });
const klass = (name: string) => ({ name, bonuses: [], startingEquipment: {}, abilityType: "arcana", arcanaMax: 0, arcanaStart: 0, spellSlots: 3 });
const religion = (name: string) => ({ name, deity: "", description: "", bonuses: [] });
const weapon = (name: string) => ({ name, type: "Simple Melee", subtype: "Simple Melee", ability: "", bonus: "+1", damage: "1d6", range: "1", break: 1 });
const spell = (name: string) => ({ name, check: null, damage: "", arcana: null, weakened: null, desc: "", gain: null, dc: null });
const def = <T,>(make: (n: string) => T, ...names: string[]) => ({ names, data: Object.fromEntries(names.map((n) => [n, make(n)])) });
const piece = (name: string, bodypart: string) => ({ name, bodypart, type: "Light", hp: 2, ac: 1, disadvantage: null });
const shield = (name: string) => ({ name, hp: 5, ac: 2, damage: "1d4", disadvantage: null });
const sort = (name: string) => ({ name, limit: 1 });
const armorKind = (over: Record<string, unknown> = {}) => ({
  armor: [piece("Leather Cap", "head"), piece("Chainmail", "chest"), piece("Padded Pants", "legs")],
  shields: [shield("Small Shield"), shield("Tower")],
  baseAc: 10,
  bodyParts: ["head", "chest", "legs", "feet"],
  weights: ["Light"],
  wearSlots: [sort("ring"), sort("necklace")],
  ...over,
});
const attribute = (name: string) => ({ name, description: "", skills: [] });
const skill = (name: string) => ({ name, attribute: "Wisdom", description: "" });
const attributesKind = (attributes: string[], skills: string[]) => ({
  attributeNames: attributes,
  attributes: Object.fromEntries(attributes.map((n) => [n, attribute(n)])),
  skillNames: skills,
  skills: Object.fromEntries(skills.map((n) => [n, skill(n)])),
  freePointsTotal: 10,
  maxPointsPerField: 3,
  xpPerPoint: 10,
});
const form = (name: string) => ({ name, icon: "", type: "replace", attributes: {}, skills: {}, hp: 20, block: 0, attack: { name: "Bite", atk: "+2", damage: "1d6", range: "1" } });
const shapes = (...forms: string[]) => ({
  Druid: { name: "Wildshape", triggerSpell: "", maxCharges: 2, resetOn: "rest", disableArcana: true, forms: Object.fromEntries(forms.map((f) => [f, form(f)])) },
});

const KINDS: Record<string, unknown> = {
  races: def(race, "Dwarf", "Orc", "Elf"),
  classes: def(klass, "Mage", "Druid"),
  religions: def(religion, "None", "Old Faith"),
  weapons: { weapons: [weapon("Club"), weapon("Dagger"), weapon("Spear"), weapon("Sling")], ammunition: [] },
  spells: { Mage: [spell("Fireball"), spell("Shield")], Druid: [spell("Thorns")] },
  armor: armorKind(),
  attributes: attributesKind(["Strength", "Wisdom", "Toughness"], ["Stealth", "Athletics"]),
  transforms: shapes("bear", "wolf"),
};

describe.skipIf(!url)("PUT /api/system-admin/[kind]: names still in use (database)", async () => {
  if (!url) return;
  process.env.DATABASE_URL = url;
  const { db } = await import("@/lib/db/client");
  const { sql, and, eq } = await import("drizzle-orm");
  const { users, campaigns, characters, campaignItems, gameSessions, systemData } = await import("@/lib/db/schema");
  const { invalidateSystemDataCache } = await import("@/lib/db/queries/system-data");
  const { PUT } = await import("./route");
  let release: () => Promise<void> = async () => {};

  const put = async (kind: string, data: unknown): Promise<Response> =>
    PUT(
      new NextRequest(`http://test/api/system-admin/${kind}`, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ data }),
      }),
      { params: Promise.resolve({ kind }) },
    );
  const stored = async (kind: string): Promise<unknown> =>
    (await db.select({ data: systemData.data }).from(systemData).where(and(eq(systemData.system, SYSTEM), eq(systemData.kind, kind))))[0]?.data;

  beforeAll(async () => {
    const { lockTestDatabase } = await import("@/lib/db/test-database-lock");
    release = await lockTestDatabase(url);
    const [{ n }] = Array.from(await db.execute(sql`SELECT (SELECT count(*) FROM characters) + (SELECT count(*) FROM system_data) AS n`)) as { n: string | number }[];
    if (Number(n) > 0) throw new Error("TEST_DATABASE_URL must point at an empty throwaway database");
  }, 600_000);

  beforeEach(async () => {
    await db.execute(sql`TRUNCATE users, campaigns, characters, campaign_items, game_sessions, system_data RESTART IDENTITY CASCADE`);
    await db.insert(systemData).values(Object.entries(KINDS).map(([kind, data]) => ({ system: SYSTEM, kind, data })));
    invalidateSystemDataCache();

    const [{ id: dm }] = await db.insert(users).values({ name: "DM" }).returning({ id: users.id });
    const [{ id: live }, { id: gone }] = await db
      .insert(campaigns)
      .values([{ userId: dm, name: "Live" }, { userId: dm, name: "Gone", deletedAt: new Date() }])
      .returning({ id: campaigns.id });
    await db.insert(characters).values([
      {
        userId: dm,
        campaignId: live,
        name: "Bram",
        data: {
          race: "Dwarf",
          class: "Mage",
          religion: "Old Faith",
          spells: [{ name: "Fireball", selected: true }, { name: "Shield", selected: false }],
          equippedWeapons: [{ name: "Club", damage: "1d6", bonus: "+1", range: "1", break: 1 }],
          equippedArmor: [{ name: "Leather Cap", bodypart: "head", ac: 1, hp: 2, maxHp: 2, disadvantage: null }],
          equippedShield: { name: "Small Shield", ac: 2, hp: 5, maxHp: 5, damage: "1d4", disadvantage: null },
          attributes: { Strength: 2, Wisdom: 0 },
          skills: { Stealth: 1 },
        },
      },
      {
        userId: dm,
        campaignId: null,
        name: "Ulla",
        data: {
          race: "Dwarf",
          class: "Druid",
          spells: [{ name: "Fireball", selected: true }],
          dmEquipment: [
            { name: "Old axe", type: "weapon", baseWeapon: "Club" },
            { name: "Old helm", type: "armor", baseArmor: "Leather Cap", bodypart: "head" },
            { name: "Moon ring", type: "misc", wearSlot: "ring" },
          ],
          transformState: { active: "bear", charges: 1, maxCharges: 2, originalData: {} },
        },
      },
      // In the trash: not counted for races, classes, religions, spells and
      // weapons; counted for armor, attributes and transforms, where a
      // transform form counts only within the character's own class.
      {
        userId: dm,
        campaignId: null,
        name: "Gone",
        data: {
          race: "Orc",
          class: "Mage",
          equippedWeapons: [{ name: "Spear" }],
          equippedArmor: [{ name: "Chainmail", bodypart: "chest", ac: 3, hp: 6, maxHp: 6, disadvantage: null }],
          attributes: { Toughness: 3 },
          transformState: { active: "bear", charges: 1, maxCharges: 2, originalData: {} },
        },
        deletedAt: new Date(),
      },
    ]);
    await db.insert(campaignItems).values([
      { campaignId: live, kind: "equipment", data: { name: "Fine dagger", type: "weapon", baseWeapon: "Dagger" } },
      { campaignId: gone, kind: "equipment", data: { name: "Lost sling", type: "weapon", baseWeapon: "Sling" } },
      { campaignId: live, kind: "equipment", data: { name: "Iron helm", type: "armor", baseArmor: "Leather Cap", bodypart: "head" } },
      { campaignId: live, kind: "equipment", data: { name: "Buckler", type: "shield", baseArmor: "Small Shield" } },
      { campaignId: live, kind: "equipment", data: { name: "Silver ring", type: "misc", wearSlot: "ring" } },
      // A weapon with armor fields left over from an earlier type: not armor.
      { campaignId: live, kind: "equipment", data: { name: "Odd stick", type: "weapon", baseArmor: "Chainmail", bodypart: "legs" } },
      { campaignId: gone, kind: "equipment", data: { name: "Lost cap", type: "armor", baseArmor: "Leather Cap", bodypart: "head" } },
    ]);
    await db.insert(gameSessions).values([
      {
        campaignId: live,
        userId: dm,
        sessionNumber: 1,
        data: {
          equipment: [
            { name: "Fine dagger", type: "weapon", baseWeapon: "Dagger" },
            { name: "Iron helm", type: "armor", baseArmor: "Leather Cap", bodypart: "head" },
            { name: "Silver ring", type: "misc", wearSlot: "ring" },
          ],
        },
      },
      {
        campaignId: live,
        userId: dm,
        sessionNumber: 2,
        data: {
          equipment: [
            { name: "Spear", type: "weapon", baseWeapon: "Spear" },
            { name: "Mail", type: "armor", baseArmor: "Chainmail", bodypart: "chest" },
          ],
        },
        deletedAt: new Date(),
      },
    ]);
  });

  afterAll(async () => {
    await db.execute(sql`TRUNCATE users, campaigns, characters, campaign_items, game_sessions, system_data RESTART IDENTITY CASCADE`);
    invalidateSystemDataCache();
    await release();
  });

  it("refuses a rename of a race that characters use, with the names and counts, and writes nothing", async () => {
    const renamed = def(race, "Dwarves", "Orc", "Elf");
    const res = await put("races", renamed);
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({
      code: "rulesNamesInUse",
      params: { names: '"Dwarf" (2/0/0)' },
      details: [{ name: "Dwarf", characters: 2, stashEntries: 0, sessions: 0 }],
    });
    expect(await stored("races")).toEqual(KINDS.races);
  });

  it("saves the removal of a race only a character in the trash uses, and of one nobody uses", async () => {
    const res = await put("races", def(race, "Dwarf"));
    expect(res.status).toBe(200);
    expect(await stored("races")).toEqual(def(race, "Dwarf"));
  });

  it("refuses the removal of a class and a religion that characters use", async () => {
    const classes = await put("classes", def(klass, "Druid"));
    expect(classes.status).toBe(409);
    expect(await classes.json()).toMatchObject({ details: [{ name: "Mage", characters: 1 }] });
    const religions = await put("religions", def(religion, "None"));
    expect(religions.status).toBe(409);
    expect(await religions.json()).toMatchObject({ details: [{ name: "Old Faith", characters: 1 }] });
    expect(await stored("classes")).toEqual(KINDS.classes);
  });

  it("counts a weapon on characters, in live stash equipment and on live session cards", async () => {
    const res = await put("weapons", { weapons: [weapon("Spear"), weapon("Sling")], ammunition: [] });
    expect(res.status).toBe(409);
    const body = (await res.json()) as { params: { names: string }; details: unknown };
    expect(body.details).toEqual([
      { name: "Club", characters: 2, stashEntries: 0, sessions: 0 },
      { name: "Dagger", characters: 0, stashEntries: 1, sessions: 1 },
    ]);
    expect(body.params.names).toBe('"Club" (2/0/0), "Dagger" (0/1/1)');
    expect(await stored("weapons")).toEqual(KINDS.weapons);
  });

  it("saves the removal of weapons only the trash and a deleted campaign use", async () => {
    const res = await put("weapons", { weapons: [weapon("Club"), weapon("Dagger")], ammunition: [] });
    expect(res.status).toBe(200);
  });

  it("counts a spell per class, and only where a character has it chosen", async () => {
    const res = await put("spells", { Mage: [spell("Shield")], Druid: [spell("Thorns"), spell("Fireball")] });
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ details: [{ name: "Mage: Fireball", characters: 1 }] });

    const unchosen = await put("spells", { Mage: [spell("Fireball")], Druid: [] });
    expect(unchosen.status).toBe(200);
  });

  it("refuses removing an armor piece and a shield that characters, stash entries and sessions use", async () => {
    const res = await put("armor", armorKind({ armor: [piece("Padded Pants", "legs")], shields: [shield("Tower")] }));
    expect(res.status).toBe(409);
    const body = (await res.json()) as { code: string; params: { names: string }; details: unknown };
    expect(body.code).toBe("rulesNamesInUse");
    expect(body.details).toEqual([
      { name: "Leather Cap", characters: 2, stashEntries: 1, sessions: 1 },
      // Only the character in the trash wears it, and only a session in the trash has it.
      { name: "Chainmail", characters: 1, stashEntries: 0, sessions: 0 },
      { name: "Small Shield", characters: 1, stashEntries: 1, sessions: 0 },
    ]);
    expect(body.params.names).toBe('"Leather Cap" (2/1/1), "Chainmail" (1/0/0), "Small Shield" (1/1/0)');
    expect(await stored("armor")).toEqual(KINDS.armor);
  });

  it("saves the removal of an armor piece and a shield that nothing uses", async () => {
    const res = await put("armor", armorKind({ armor: [piece("Leather Cap", "head"), piece("Chainmail", "chest")], shields: [shield("Small Shield")] }));
    expect(res.status).toBe(200);
  });

  it("refuses removing a body part that armor sits on, counting DM armor, stash and session armor", async () => {
    const res = await put("armor", armorKind({ bodyParts: ["legs", "feet"] }));
    expect(res.status).toBe(409);
    expect(((await res.json()) as { details: unknown }).details).toEqual([
      { name: "head", characters: 2, stashEntries: 1, sessions: 1 },
      { name: "chest", characters: 1, stashEntries: 0, sessions: 0 },
    ]);
    expect(await stored("armor")).toEqual(KINDS.armor);

    // A weapon's leftover body part is no armor on it.
    const unused = await put("armor", armorKind({ armor: [piece("Leather Cap", "head"), piece("Chainmail", "chest")], bodyParts: ["head", "chest"] }));
    expect(unused.status).toBe(200);
  });

  it("refuses removing a sort of worn equipment that misc equipment is worn as", async () => {
    const res = await put("armor", armorKind({ wearSlots: [sort("necklace")] }));
    expect(res.status).toBe(409);
    expect(((await res.json()) as { details: unknown }).details).toEqual([{ name: "ring", characters: 1, stashEntries: 1, sessions: 1 }]);

    const unused = await put("armor", armorKind({ wearSlots: [sort("ring")] }));
    expect(unused.status).toBe(200);
  });

  it("refuses removing an attribute or skill a character has points in, a character in the trash too", async () => {
    const res = await put("attributes", attributesKind(["Wisdom"], ["Athletics"]));
    expect(res.status).toBe(409);
    expect(((await res.json()) as { details: unknown }).details).toEqual([
      { name: "Strength", characters: 1, stashEntries: 0, sessions: 0 },
      { name: "Toughness", characters: 1, stashEntries: 0, sessions: 0 },
      { name: "Stealth", characters: 1, stashEntries: 0, sessions: 0 },
    ]);
    expect(await stored("attributes")).toEqual(KINDS.attributes);

    // Bram has Wisdom at 0: nothing is kept under it.
    const zero = await put("attributes", attributesKind(["Strength", "Toughness"], ["Stealth"]));
    expect(zero.status).toBe(200);
  });

  it("refuses removing the transform form a character of that class is in", async () => {
    const res = await put("transforms", shapes("wolf"));
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ params: { names: '"Druid: bear" (1/0/0)' }, details: [{ name: "Druid: bear", characters: 1 }] });
    expect(await stored("transforms")).toEqual(KINDS.transforms);

    const unused = await put("transforms", shapes("bear"));
    expect(unused.status).toBe(200);
  });

  it("saves a race's bonuses in the structured form and refuses one to an unknown stat with a code that names the line", async () => {
    const withBonuses = (bonuses: unknown) => ({ ...(KINDS.races as object), data: { ...(KINDS.races as { data: object }).data, Elf: { ...race("Elf"), bonuses } } });

    const bad = await put("races", withBonuses({ bonuses: [{ stat: "Might", value: 2 }], notes: [] }));
    expect(bad.status).toBe(400);
    expect(await bad.json()).toMatchObject({ code: "bonusUnknownStat", params: { name: "Elf", line: "+2 Might" } });
    expect(await stored("races")).toEqual(KINDS.races);

    const fraction = await put("races", withBonuses({ bonuses: [{ stat: "Strength", value: 1.5 }], notes: [] }));
    expect(fraction.status).toBe(400);
    expect(await fraction.json()).toMatchObject({ code: "bonusNotWhole", params: { name: "Elf", line: "+1.5 Strength" } });

    const unsigned = await put("races", withBonuses(["2 Strength"]));
    expect(await unsigned.json()).toMatchObject({ code: "bonusNoSign", params: { name: "Elf", line: "2 Strength" } });

    const good = { bonuses: [{ stat: "Strength", value: 2 }, { stat: "Stealth", value: -1 }], notes: ["Darkvision"] };
    const ok = await put("races", withBonuses(good));
    expect(ok.status).toBe(200);
    expect(((await stored("races")) as { data: Record<string, { bonuses: unknown }> }).data.Elf.bonuses).toEqual(good);
  });
});
