import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { sql } from "drizzle-orm";
import { bookDownloads } from "@/lib/db/schema";

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("book downloads", () => {
  // The client reads DATABASE_URL when it is imported, so it is imported here.
  let db: typeof import("@/lib/db/client").db;
  let countBookDownload: typeof import("./book-downloads").countBookDownload;
  let getBookDownloadStats: typeof import("./book-downloads").getBookDownloadStats;
  let release: () => Promise<void> = async () => {};
  beforeAll(async () => {
    const { lockTestDatabase } = await import("@/lib/db/test-database-lock");
    release = await lockTestDatabase(url ?? "");
    vi.stubEnv("DATABASE_URL", url);
    ({ db } = await import("@/lib/db/client"));
    ({ countBookDownload, getBookDownloadStats } = await import("./book-downloads"));
  }, 600_000);

  const clear = async (): Promise<void> => void (await db.delete(bookDownloads));
  beforeEach(clear);
  afterAll(async () => {
    await clear();
    await release();
  });

  const day = (ago: number) => sql`(now() AT TIME ZONE 'UTC')::date - ${ago}::int`;

  it("is zero before the first download", async () => {
    expect(await getBookDownloadStats()).toEqual({ total: 0, swedish: 0, byLanguage: { sv: 0, en: 0, es: 0 }, last30Days: 0, today: 0 });
  });

  it("counts downloads at the same time in one row a day, per language", async () => {
    await Promise.all(Array.from({ length: 9 }, (_, i) => countBookDownload(i < 2 ? "sv" : i < 5 ? "en" : "es")));
    expect(await getBookDownloadStats()).toEqual({ total: 9, swedish: 2, byLanguage: { sv: 2, en: 3, es: 4 }, last30Days: 9, today: 9 });
    const rows = await db.select().from(bookDownloads);
    expect(rows).toHaveLength(1);
    // count and count_sv as the previous code version wrote them, beside the number per language.
    expect(rows[0]).toMatchObject({ count: 9, countSv: 2, counts: { sv: 2, en: 3, es: 4 } });
  });

  it("reads a day from before the count per language, and one a rolled-back version counted in, as English and Swedish", async () => {
    await db.insert(bookDownloads).values([{ day: day(3), count: 10, countSv: 4 }, { day: day(1), count: 5, countSv: 2, counts: { sv: 1, en: 1, es: 1 } }]);
    expect(await getBookDownloadStats()).toEqual({ total: 15, swedish: 6, byLanguage: { sv: 6, en: 8, es: 1 }, last30Days: 15, today: 0 });
  });

  it("refuses counts that are not an object", async () => {
    await expect(db.execute(sql`INSERT INTO book_downloads (day, count, counts) VALUES (current_date, 1, '[1]'::jsonb)`)).rejects.toThrow();
  });

  it("separates today, the last 30 days and the total", async () => {
    await db.insert(bookDownloads).values([{ day: day(0), count: 1 }, { day: day(29), count: 10 }, { day: day(30), count: 100 }]);
    expect(await getBookDownloadStats()).toEqual({ total: 111, swedish: 0, byLanguage: { sv: 0, en: 111, es: 0 }, last30Days: 11, today: 1 });
  });
});
