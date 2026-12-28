import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

// drizzle/_custom_shop gives campaign_items a price, a stock and a tick for
// the custom shop, with their CHECKs, and lets the shop log name the DM's
// equipment. It has already run on the test database; this runs it again
// (a second run must change nothing) and reads what it left.

const url = process.env.TEST_DATABASE_URL;

const dir = join(process.cwd(), "drizzle");
const journal = JSON.parse(readFileSync(join(dir, "meta", "_journal.json"), "utf8")) as { entries: { tag: string }[] };
const tag = journal.entries.find((e) => e.tag.endsWith("_custom_shop"))?.tag;
if (!tag) throw new Error("no migration _custom_shop in the journal");
const migration = readFileSync(join(dir, `${tag}.sql`), "utf8");

describe.skipIf(!url)("custom shop migration (database)", async () => {
  if (!url) return;
  process.env.DATABASE_URL = url;
  const { db } = await import("@/lib/db/client");
  const { sql } = await import("drizzle-orm");
  const { users, campaigns, campaignItems, characters, campaignShopLog } = await import("@/lib/db/schema");
  let release: () => Promise<void> = async () => {};

  const runMigration = async (): Promise<void> => {
    const { default: postgres } = await import("postgres");
    const client = postgres(url, { max: 1, onnotice: () => {} });
    try {
      await client.begin(async (tx) => {
        for (const stmt of migration.split("--> statement-breakpoint")) {
          if (stmt.trim()) await tx.unsafe(stmt);
        }
      });
    } finally {
      await client.end();
    }
  };
  const rows = async <T,>(query: ReturnType<typeof sql>): Promise<T[]> => Array.from(await db.execute(query)) as T[];
  const truncate = () => db.execute(sql`TRUNCATE users, campaigns, characters, campaign_items, campaign_shop_log RESTART IDENTITY CASCADE`);

  beforeAll(async () => {
    const { lockTestDatabase } = await import("@/lib/db/test-database-lock");
    release = await lockTestDatabase(url);
    await truncate();
  }, 600_000);

  afterAll(async () => {
    await truncate();
    await release();
  });

  it("runs again without an error and leaves the columns, defaults and constraints as they were", async () => {
    const [{ id: dm }] = await db.insert(users).values({ name: "DM" }).returning({ id: users.id });
    const [{ id: campaignId }] = await db.insert(campaigns).values({ userId: dm, name: "C" }).returning({ id: campaigns.id });
    // A row as the previous code writes it: without the new columns.
    await db.execute(sql`INSERT INTO campaign_items (campaign_id, kind, data) VALUES (${campaignId}, 'equipment', '{"name":"Gammal"}'::jsonb)`);
    await runMigration();
    await runMigration();

    const columns = await rows<{ column_name: string; data_type: string; column_default: string | null; is_nullable: string }>(sql`
      SELECT column_name, data_type, column_default, is_nullable FROM information_schema.columns
      WHERE table_name = 'campaign_items' AND column_name LIKE 'shop_%' ORDER BY column_name`);
    expect(columns).toEqual([
      { column_name: "shop_included", data_type: "boolean", column_default: "false", is_nullable: "NO" },
      { column_name: "shop_price", data_type: "text", column_default: null, is_nullable: "YES" },
      { column_name: "shop_stock", data_type: "integer", column_default: "0", is_nullable: "NO" },
    ]);
    const checks = await rows<{ conname: string }>(sql`
      SELECT conname FROM pg_constraint
      WHERE conname IN ('campaign_items_shop_stock_check', 'campaign_items_shop_price_size', 'campaign_items_shop_included_check', 'campaign_shop_log_kind_check')
      ORDER BY conname`);
    expect(checks.map((c) => c.conname)).toEqual([
      "campaign_items_shop_included_check",
      "campaign_items_shop_price_size",
      "campaign_items_shop_stock_check",
      "campaign_shop_log_kind_check",
    ]);

    const [old] = await db.select({ price: campaignItems.shopPrice, stock: campaignItems.shopStock, included: campaignItems.shopIncluded }).from(campaignItems);
    expect(old).toEqual({ price: null, stock: 0, included: false });

    const [{ id: characterId }] = await db.insert(characters).values({ userId: dm, campaignId, name: "Bo", data: {} }).returning({ id: characters.id });
    await db.insert(campaignShopLog).values({ campaignId, characterId, action: "buy", kind: "equipment", itemName: "Gammal", quantity: 1, price: 1 });
    await expect(db.execute(sql`INSERT INTO campaign_shop_log (campaign_id, character_id, action, kind, item_name, quantity, price) VALUES (${campaignId}, ${characterId}, 'buy', 'quest', 'x', 1, 1)`)).rejects.toThrow();
  });
});
