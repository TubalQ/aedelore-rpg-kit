import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { PACK_ROW_ID_PATTERN } from "@/lib/schemas/character";
import { ownedGearOf, ownedGearGrowth } from "@/lib/character/owned-gear";

// drizzle/_legacy_gear_provenance marks owned gear that no purchase
// backs as free before selling ships: per character and unit (kind and
// name), its own purchases first, then what is left of its campaign's
// purchases (gives and thefts move bought gear within a campaign), worn
// pieces before pack rows. The migration has already run on the empty test
// database, where it changes nothing; this runs its SQL again on rows like
// the live ones.

const url = process.env.TEST_DATABASE_URL;

const dir = join(process.cwd(), "drizzle");
const journal = JSON.parse(readFileSync(join(dir, "meta", "_journal.json"), "utf8")) as { entries: { tag: string }[] };
const tag = journal.entries.find((e) => e.tag.endsWith("_legacy_gear_provenance"))?.tag;
if (!tag) throw new Error("no migration _legacy_gear_provenance in the journal");
const migration = readFileSync(join(dir, `${tag}.sql`), "utf8");

const ANY_ID = expect.stringMatching(PACK_ROW_ID_PATTERN);
type Row = Record<string, unknown>;
const ref = (kind: string, name: string, extra: Row = {}) => ({ kind, name, ...extra });
const packRow = (id: string, name: string, kind: string, quantity: number, extra: Row = {}) => ({ id, name, description: "", quantity, ref: ref(kind, name), ...extra });
const weapon = (name: string, extra: Row = {}) => ({ name, damage: "1d6", bonus: "", range: "", break: 0, ...extra });
const armor = (name: string, bodypart: string, extra: Row = {}) => ({ name, bodypart, ac: 1, hp: 8, maxHp: 8, disadvantage: null, ...extra });

describe.skipIf(!url)("legacy gear provenance migration (database)", async () => {
  if (!url) return;
  process.env.DATABASE_URL = url;
  const { db } = await import("@/lib/db/client");
  const { sql, eq } = await import("drizzle-orm");
  const { users, campaigns, characters, campaignShopLog } = await import("@/lib/db/schema");
  let release: () => Promise<void> = async () => {};

  const notices: string[] = [];
  const runMigration = async (): Promise<void> => {
    const { default: postgres } = await import("postgres");
    const client = postgres(url, { max: 1, onnotice: (n) => notices.push(String(n.message)) });
    try {
      for (const stmt of migration.split("--> statement-breakpoint")) {
        if (stmt.trim()) await client.unsafe(stmt);
      }
    } finally {
      await client.end();
    }
  };
  const truncate = () => db.execute(sql`TRUNCATE users, campaigns, characters, campaign_shop_log RESTART IDENTITY CASCADE`);
  const stored = async (id: number) => (await db.select({ data: characters.data }).from(characters).where(eq(characters.id, id)))[0]?.data as Row;

  let player: string;
  let camp: number;
  let otherCamp: number;
  const newChar = async (name: string, data: Row, campaignId: number | null = camp, deleted = false): Promise<number> => {
    const [{ id }] = await db
      .insert(characters)
      .values({ userId: player, campaignId, name, data, ...(deleted ? { deletedAt: new Date() } : {}) })
      .returning({ id: characters.id });
    return id;
  };
  const bought = (characterId: number, kind: "weapon" | "armor" | "shield", itemName: string, quantity: number, campaignId = camp) =>
    db.insert(campaignShopLog).values({ campaignId, characterId, action: "buy", kind, itemName, quantity, price: 100 });

  beforeAll(async () => {
    const { lockTestDatabase } = await import("@/lib/db/test-database-lock");
    release = await lockTestDatabase(url);
    const [{ count }] = Array.from(await db.execute(sql`SELECT count(*)::int AS count FROM characters`)) as { count: number }[];
    if (count > 0) throw new Error("TEST_DATABASE_URL must point at an empty throwaway database");
  }, 600_000);

  beforeEach(async () => {
    notices.length = 0;
    await truncate();
    [{ id: player }] = await db.insert(users).values({ name: "P" }).returning({ id: users.id });
    [{ id: camp }, { id: otherCamp }] = await db
      .insert(campaigns)
      .values([{ userId: player, name: "Shop" }, { userId: player, name: "Elsewhere" }])
      .returning({ id: campaigns.id });
  });

  afterAll(async () => {
    await truncate();
    await release();
  });

  it("keeps units a purchase backs, splits a row past them with a fresh id, and marks an unbought row free", async () => {
    const buyer = await newChar("Buyer", { inventory: [packRow("aaaaaaaaaaa1", "Club", "weapon", 3), { name: "Rope", description: "", quantity: 1, id: "aaaaaaaaaaa2" }] });
    const picker = await newChar("Picker", { inventory: [packRow("aaaaaaaaaaa1", "Longsword", "weapon", 1, { description: "taken off" })] });
    await bought(buyer, "weapon", "Club", 2);
    await runMigration();
    expect((await stored(buyer)).inventory).toEqual([
      packRow("aaaaaaaaaaa1", "Club", "weapon", 2),
      { ...packRow("x", "Club", "weapon", 1), id: ANY_ID, free: true },
      { name: "Rope", description: "", quantity: 1, id: "aaaaaaaaaaa2" },
    ]);
    const ids = ((await stored(buyer)).inventory as { id: string }[]).map((r) => r.id);
    expect(new Set(ids).size).toBe(3);
    expect((await stored(picker)).inventory).toEqual([packRow("aaaaaaaaaaa1", "Longsword", "weapon", 1, { description: "taken off", free: true })]);
    expect(notices).toContain("data: legacy gear: 2 owned units backed by a purchase stay owned");
    expect(notices).toContain("data: legacy gear: 2 pack units marked free (1 rows split) and 0 worn pieces no longer owned, in 2 characters");
  });

  it("keeps gear given or stolen within the campaign, by what is left of its purchases, and never across campaigns", async () => {
    const giver = await newChar("Giver", { inventory: [] });
    const receiver = await newChar("Receiver", { inventory: [packRow("aaaaaaaaaaa1", "Mace", "weapon", 1)] });
    const elsewhere = await newChar("Elsewhere", { inventory: [packRow("aaaaaaaaaaa1", "Mace", "weapon", 1)] }, otherCamp);
    // Bought in the first campaign, now in the other: its own purchase still backs it.
    const mover = await newChar("Mover", { inventory: [packRow("aaaaaaaaaaa1", "Dagger", "weapon", 1)] }, otherCamp);
    await bought(giver, "weapon", "Mace", 1);
    await bought(mover, "weapon", "Dagger", 1);
    await runMigration();
    expect((await stored(receiver)).inventory).toEqual([packRow("aaaaaaaaaaa1", "Mace", "weapon", 1)]);
    expect((await stored(elsewhere)).inventory).toEqual([packRow("aaaaaaaaaaa1", "Mace", "weapon", 1, { free: true })]);
    expect((await stored(mover)).inventory).toEqual([packRow("aaaaaaaaaaa1", "Dagger", "weapon", 1)]);
    expect((await stored(giver)).inventory).toEqual([]);
  });

  it("counts worn owned pieces first: an unbought worn piece is no longer owned, and a pack row past a bought worn one becomes free", async () => {
    const wearer = await newChar("Wearer", {
      equippedWeapons: [weapon("Dagger", { owned: true })],
      equippedArmor: [armor("Chain Gloves", "hands", { owned: true }), armor("Leather Cap", "head", { owned: true, starting: true })],
      equippedShield: { name: "Small Shield", ac: 1, hp: 5, maxHp: 5, damage: "", disadvantage: null, owned: true },
      inventory: [packRow("aaaaaaaaaaa1", "Dagger", "weapon", 1)],
    });
    await bought(wearer, "weapon", "Dagger", 1);
    await bought(wearer, "shield", "Small Shield", 1);
    await runMigration();
    const data = await stored(wearer);
    expect(data.equippedWeapons).toEqual([weapon("Dagger", { owned: true })]);
    expect(data.equippedArmor).toEqual([armor("Chain Gloves", "hands"), armor("Leather Cap", "head", { owned: true, starting: true })]);
    expect(data.equippedShield).toMatchObject({ name: "Small Shield", owned: true });
    expect(data.inventory).toEqual([packRow("aaaaaaaaaaa1", "Dagger", "weapon", 1, { free: true })]);
    expect(notices).toContain("data: legacy gear: 1 pack units marked free (0 rows split) and 1 worn pieces no longer owned, in 1 characters");
  });

  it("leaves starting gear, free rows, rows without a reference and the DM's equipment alone, and counts a wildshape's weapons set aside", async () => {
    const pack = [
      packRow("aaaaaaaaaaa1", "Leather Cap", "armor", 1, { starting: true }),
      packRow("aaaaaaaaaaa2", "Club", "weapon", 2, { free: true }),
      { name: "Arrows (20)", description: "", quantity: 4, id: "aaaaaaaaaaa3" },
    ];
    const keeper = await newChar("Keeper", {
      inventory: pack,
      equippedWeapons: [weapon("Frost Blade", { owned: true, stashId: 3 }), weapon("Claws")],
      transformState: { active: "Wolf", charges: 1, maxCharges: 2, originalData: { equippedWeapons: [weapon("Spear", { owned: true })] } },
    });
    const trashed = await newChar("Trashed", { inventory: [packRow("aaaaaaaaaaa1", "Spear", "weapon", 1)] }, camp, true);
    await runMigration();
    const data = await stored(keeper);
    expect(data.inventory).toEqual(pack);
    expect(data.equippedWeapons).toEqual([weapon("Frost Blade", { owned: true, stashId: 3 }), weapon("Claws")]);
    expect(data.transformState).toEqual({ active: "Wolf", charges: 1, maxCharges: 2, originalData: { equippedWeapons: [weapon("Spear")] } });
    expect((await stored(trashed)).inventory).toEqual([packRow("aaaaaaaaaaa1", "Spear", "weapon", 1, { free: true })]);
  });

  it("changes nothing on a second run, and leaves gear that only grew less owned (a save check after it holds)", async () => {
    const buyer = await newChar("Buyer", { inventory: [packRow("aaaaaaaaaaa1", "Club", "weapon", 3)], equippedArmor: [armor("Chain Gloves", "hands", { owned: true })] });
    await bought(buyer, "weapon", "Club", 1);
    const before = await stored(buyer);
    await runMigration();
    const once = await stored(buyer);
    notices.length = 0;
    await runMigration();
    expect(await stored(buyer)).toEqual(once);
    expect(notices).toContain("data: legacy gear: 0 pack units marked free (0 rows split) and 0 worn pieces no longer owned, in 0 characters");
    // Nothing owned was made: the owned units only went down.
    expect(ownedGearGrowth(ownedGearOf(before), ownedGearOf(once))).toBeNull();
  });

  it("says when a campaign's log may have lost purchases to its trim", async () => {
    const buyer = await newChar("Buyer", { inventory: [] });
    await db.insert(campaignShopLog).values(Array.from({ length: 500 }, () => ({ campaignId: camp, characterId: buyer, action: "repair" as const, kind: "armor" as const, itemName: "Cap", quantity: 1, price: 1 })));
    await runMigration();
    expect(notices).toContain("data: legacy gear: 1 campaigns have 500 or more shop log lines; purchases trimmed from the log back nothing");
  });
});
