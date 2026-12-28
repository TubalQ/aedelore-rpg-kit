import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { wikiBooks } from "@/lib/db/schema";

const url = process.env.TEST_DATABASE_URL;

// The book page's link to the ready adventures: the wiki book that lists them.
describe.skipIf(!url)("the wiki book that lists the ready campaigns", () => {
  // The client reads DATABASE_URL when it is imported, so it is imported here.
  let db: typeof import("@/lib/db/client").db;
  let getReadyCampaignsBookSlug: typeof import("./wiki").getReadyCampaignsBookSlug;
  let release: () => Promise<void> = async () => {};
  beforeAll(async () => {
    const { lockTestDatabase } = await import("@/lib/db/test-database-lock");
    release = await lockTestDatabase(url ?? "");
    vi.stubEnv("DATABASE_URL", url);
    ({ db } = await import("@/lib/db/client"));
    ({ getReadyCampaignsBookSlug } = await import("./wiki"));
  }, 600_000);

  const clear = async (): Promise<void> => void (await db.delete(wikiBooks));
  beforeEach(clear);
  afterAll(async () => {
    await clear();
    await release();
  });

  it("is none without such a book, or when it lies in the trash", async () => {
    await db.insert(wikiBooks).values([{ slug: "lore", title: "Lore" }, { slug: "old", title: "Old", listsReadyCampaigns: true, deletedAt: new Date() }]);
    expect(await getReadyCampaignsBookSlug()).toBeNull();
  });

  it("is the first one in the wiki's order", async () => {
    await db.insert(wikiBooks).values([
      { slug: "later", title: "A later", listsReadyCampaigns: true, sortOrder: 2 },
      { slug: "adventures", title: "B adventures", listsReadyCampaigns: true, sortOrder: 1 },
    ]);
    expect(await getReadyCampaignsBookSlug()).toBe("adventures");
  });
});
