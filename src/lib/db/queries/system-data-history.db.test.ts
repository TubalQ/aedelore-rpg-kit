import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

// The history of the rules data: every save of a system_data row
// keeps the value it replaced in system_data_history, with the admin who
// saved and when the old value had been saved, the newest 50 per kind. Filled
// by a trigger in the migration found by its name in the journal. Same setup
// as the other *.db.test.ts files: an empty throwaway database with the schema.

const url = process.env.TEST_DATABASE_URL;

const dir = join(process.cwd(), "drizzle");
const journal = JSON.parse(readFileSync(join(dir, "meta", "_journal.json"), "utf8")) as { entries: { tag: string }[] };
const tag = journal.entries.find((e) => e.tag.endsWith("_system_data_history_and_checks"))?.tag;
if (!tag) throw new Error("no migration _system_data_history_and_checks in the journal");
const KEPT = 50;

describe.skipIf(!url)("system data history (database)", async () => {
  if (!url) return;
  process.env.DATABASE_URL = url;
  const { db } = await import("@/lib/db/client");
  const { sql, and, eq, asc } = await import("drizzle-orm");
  const { users, systemData, systemDataHistory } = await import("@/lib/db/schema");
  const { setKind } = await import("./system-data");
  const { DEFAULT_SYSTEM } = await import("@/systems");
  const system = process.env.NEXT_PUBLIC_ACTIVE_SYSTEM ?? DEFAULT_SYSTEM;
  let release: () => Promise<void> = async () => {};
  let admin: string;

  const history = (kind: string) =>
    db
      .select({ data: systemDataHistory.data, changedBy: systemDataHistory.changedBy, updatedAt: systemDataHistory.updatedAt })
      .from(systemDataHistory)
      .where(and(eq(systemDataHistory.system, system), eq(systemDataHistory.kind, kind)))
      .orderBy(asc(systemDataHistory.id));
  const savedAt = async (kind: string): Promise<Date> =>
    (await db.select({ updatedAt: systemData.updatedAt }).from(systemData).where(and(eq(systemData.system, system), eq(systemData.kind, kind))))[0].updatedAt;

  beforeAll(async () => {
    const { lockTestDatabase } = await import("@/lib/db/test-database-lock");
    release = await lockTestDatabase(url);
    const [{ n }] = Array.from(await db.execute(sql`SELECT (SELECT count(*) FROM characters) + (SELECT count(*) FROM system_data) AS n`)) as { n: string | number }[];
    if (Number(n) > 0) throw new Error("TEST_DATABASE_URL must point at an empty throwaway database");
  }, 600_000);

  beforeEach(async () => {
    await db.execute(sql`TRUNCATE users, system_data, system_data_history RESTART IDENTITY CASCADE`);
    [{ id: admin }] = await db.insert(users).values({ name: "Admin", isAdmin: true }).returning({ id: users.id });
  });

  afterAll(async () => {
    await db.execute(sql`TRUNCATE users, system_data, system_data_history RESTART IDENTITY CASCADE`);
    await release();
  });

  it(`is made by the migration ${tag}`, async () => {
    const triggers = Array.from(
      await db.execute(sql`SELECT tgname FROM pg_trigger WHERE tgrelid = 'system_data'::regclass AND NOT tgisinternal ORDER BY tgname`),
    ) as { tgname: string }[];
    expect(triggers.map((t) => t.tgname)).toEqual(["system_data_keep_history_on_delete", "system_data_keep_history_on_update"]);
  });

  it("keeps the value an admin's save replaced, with the admin and when that value was saved", async () => {
    await setKind("races", { names: ["Dwarf"] }, admin);
    // The first save makes the row: nothing was replaced.
    expect(await history("races")).toEqual([]);
    const first = await savedAt("races");

    await setKind("races", { names: ["Dwarf", "Elf"] }, admin);
    expect(await history("races")).toEqual([{ data: { names: ["Dwarf"] }, changedBy: admin, updatedAt: first }]);
  });

  it("names no one for a save without a user, also right after an admin's save", async () => {
    await setKind("races", { names: ["Dwarf"] }, null);
    await setKind("races", { names: ["Elf"] }, admin);
    await setKind("races", { names: ["Orc"] }, null);
    await db.update(systemData).set({ data: { names: ["Human"] } }).where(eq(systemData.kind, "races"));
    expect((await history("races")).map((h) => h.changedBy)).toEqual([admin, null, null]);
  });

  it("adds nothing for a save that keeps the value, and keeps a deleted row's value", async () => {
    await setKind("weapons", { weapons: [] }, admin);
    await setKind("weapons", { weapons: [] }, admin);
    expect(await history("weapons")).toEqual([]);
    await db.delete(systemData).where(eq(systemData.kind, "weapons"));
    expect((await history("weapons")).map((h) => h.data)).toEqual([{ weapons: [] }]);
  });

  it(`keeps the newest ${KEPT} values per kind: the ${KEPT + 1}st edit drops the oldest`, async () => {
    await setKind("spells", { v: 0 }, admin);
    await setKind("classes", { v: 0 }, admin);
    await setKind("classes", { v: 1 }, admin);
    for (let v = 1; v <= KEPT; v++) await setKind("spells", { v }, admin);
    // Edits 1 to 50 replaced the values 0 to 49.
    expect((await history("spells")).map((h) => h.data)).toEqual(Array.from({ length: KEPT }, (_, v) => ({ v })));

    await setKind("spells", { v: KEPT + 1 }, admin);
    const kept = (await history("spells")).map((h) => h.data);
    expect(kept).toHaveLength(KEPT);
    expect(kept[0]).toEqual({ v: 1 });
    expect(kept.at(-1)).toEqual({ v: KEPT });
    // Another kind keeps its own.
    expect((await history("classes")).map((h) => h.data)).toEqual([{ v: 0 }]);
  });
});
