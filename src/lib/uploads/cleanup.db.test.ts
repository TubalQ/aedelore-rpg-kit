import { mkdtempSync, mkdirSync, rmSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

// Uploaded files go when the last row that used them is deleted for good:
// a character's portrait (by hand and by the trash purge), a wiki page's,
// chapter's or book's images. A file any other row names stays, whatever
// that row's state. The uploads tree is a temporary folder (process.cwd()
// points there), so the real public/uploads is never touched.

const url = process.env.TEST_DATABASE_URL;
const DAY = 24 * 60 * 60 * 1000;

describe.skipIf(!url)("removing uploads nothing refers to (database)", async () => {
  if (!url) return;
  process.env.DATABASE_URL = url;
  const { db } = await import("@/lib/db/client");
  const { eq, sql } = await import("drizzle-orm");
  const { users, campaigns, campaignItems, characters, wikiBooks, wikiChapters, wikiPages, wikiTranslations, systemData } = await import("@/lib/db/schema");
  const { permanentDeleteCharacter } = await import("@/lib/db/queries/characters");
  const { permanentDeleteBook, permanentDeleteChapter, permanentDeletePage } = await import("@/lib/db/queries/wiki");
  const { purgeTrash } = await import("@/lib/db/queries/trash-purge");
  const { removeUnreferencedUploads } = await import("./cleanup");

  let release: () => Promise<void> = async () => {};
  let cwd = "";
  let me = "";
  const uploads = () => join(cwd, "public", "uploads");
  /** Writes a file under the uploads tree and gives its /api/media address. */
  const upload = (path: string): string => {
    const file = join(uploads(), path);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, "x");
    return `/api/media/${path}`;
  };
  const stored = (path: string): boolean => existsSync(join(uploads(), path));
  const trashed = new Date(Date.now() - DAY);

  const truncate = () => db.execute(sql`TRUNCATE users, campaigns, characters, campaign_items, wiki_books, app_settings, system_data, system_data_history RESTART IDENTITY CASCADE`);

  beforeAll(async () => {
    const { lockTestDatabase } = await import("@/lib/db/test-database-lock");
    release = await lockTestDatabase(url);
  }, 600_000);
  beforeEach(async () => {
    await truncate();
    cwd = mkdtempSync(join(tmpdir(), "uploads-cleanup-"));
    vi.spyOn(process, "cwd").mockReturnValue(cwd);
    [{ id: me }] = await db.insert(users).values({ name: "Owner" }).returning({ id: users.id });
  });
  afterEach(() => {
    vi.restoreAllMocks();
    rmSync(cwd, { recursive: true, force: true });
  });
  afterAll(async () => {
    await truncate();
    await release();
  });

  const character = async (avatarImage: string, deletedAt: Date | null = trashed): Promise<number> => {
    const [{ id }] = await db.insert(characters).values({ userId: me, name: `C${Math.random()}`, data: { avatarImage }, deletedAt }).returning({ id: characters.id });
    return id;
  };

  it("removes a deleted character's portrait", async () => {
    const portrait = upload("images/character/2026-11/char-1-aaa.webp");
    const id = await character(portrait);
    expect(await permanentDeleteCharacter(id, me)).not.toBeNull();
    expect(stored("images/character/2026-11/char-1-aaa.webp")).toBe(false);
  });

  it("keeps a portrait another character names, also one in the trash, and one only the old /uploads address names", async () => {
    const shared = upload("images/character/2026-11/char-2-bbb.webp");
    const old = upload("images/character/2026-07/char-3-ccc.webp");
    const id = await character(JSON.stringify([shared, old]));
    await character(shared, trashed);
    await character("/uploads/images/character/2026-07/char-3-ccc.webp", null);
    await permanentDeleteCharacter(id, me);
    expect(stored("images/character/2026-11/char-2-bbb.webp")).toBe(true);
    expect(stored("images/character/2026-07/char-3-ccc.webp")).toBe(true);
  });

  it("keeps a portrait a stash entry, a wiki page or the game data names by its file name", async () => {
    const inStash = upload("images/character/2026-11/char-4-ddd.webp");
    const inWiki = upload("images/character/2026-11/char-5-eee.webp");
    const inData = upload("images/character/2026-11/char-6-fff.webp");
    const id = await character(`${inStash} ${inWiki} ${inData}`);
    const [{ id: camp }] = await db.insert(campaigns).values({ userId: me, name: "Camp" }).returning({ id: campaigns.id });
    await db.insert(campaignItems).values({ campaignId: camp, kind: "equipment", data: { name: "Locket", image: inStash } });
    const [{ id: book }] = await db.insert(wikiBooks).values({ slug: "b", title: "B" }).returning({ id: wikiBooks.id });
    await db.insert(wikiPages).values({ bookId: book, slug: "p", title: "P", content: `<img src="${inWiki}">`, deletedAt: trashed });
    await db.insert(systemData).values({ system: "test", kind: "landing", data: { hero: { image: "char-6-fff.webp" } } });
    await permanentDeleteCharacter(id, me);
    for (const path of ["char-4-ddd", "char-5-eee", "char-6-fff"]) expect(stored(`images/character/2026-11/${path}.webp`)).toBe(true);
  });

  it("removes the portrait of a character the trash purge deletes", async () => {
    const portrait = upload("images/character/2026-11/char-7-ggg.webp");
    await db.insert(characters).values({ userId: me, name: "Old", data: { avatarImage: portrait }, deletedAt: new Date(Date.now() - 40 * DAY) });
    expect((await purgeTrash()).characters).toBe(1);
    expect(stored("images/character/2026-11/char-7-ggg.webp")).toBe(false);
  });

  it("removes a deleted page's images unless another page uses them, and never the imported gallery", async () => {
    const own = upload("wiki/wiki-1-a.webp");
    const shared = upload("wiki/wiki-2-b.webp");
    const v1 = upload("images/wiki/2026-04/old-tower-1.webp");
    const gallery = upload("images/gallery/2025-09/harbor-map.webp");
    const [{ id: book }] = await db.insert(wikiBooks).values({ slug: "b", title: "B" }).returning({ id: wikiBooks.id });
    const [{ id: page }] = await db
      .insert(wikiPages)
      .values({ bookId: book, slug: "gone", title: "Gone", content: `<p><img src="${own}"><img src="${shared}"><img src="/uploads/images/wiki/2026-04/old-tower-1.webp"><img src="${gallery}"></p>`, deletedAt: trashed })
      .returning({ id: wikiPages.id });
    await db.insert(wikiPages).values({ bookId: book, slug: "other", title: "Other", content: `<img src="${shared}">` });
    await permanentDeletePage(page);
    expect([stored("wiki/wiki-1-a.webp"), stored("wiki/wiki-2-b.webp"), stored("images/wiki/2026-04/old-tower-1.webp"), stored("images/gallery/2025-09/harbor-map.webp")])
      .toEqual([false, true, false, true]);
    expect(v1).toContain("old-tower");
  });

  it("removes nothing for a page that is not in the trash", async () => {
    const own = upload("wiki/wiki-3-c.webp");
    const [{ id: book }] = await db.insert(wikiBooks).values({ slug: "b", title: "B" }).returning({ id: wikiBooks.id });
    const [{ id: page }] = await db.insert(wikiPages).values({ bookId: book, slug: "live", title: "Live", content: `<img src="${own}">` }).returning({ id: wikiPages.id });
    await permanentDeletePage(page);
    expect(stored("wiki/wiki-3-c.webp")).toBe(true);
    expect((await db.select().from(wikiPages).where(eq(wikiPages.id, page))).length).toBe(1);
  });

  it("removes the images of a deleted book's pages and cover, and keeps those of a chapter's pages left in the trash", async () => {
    const cover = upload("wiki/wiki-4-cover.webp");
    const inPage = upload("wiki/wiki-5-d.webp");
    const inChapterPage = upload("wiki/wiki-6-e.webp");
    const [{ id: book }] = await db.insert(wikiBooks).values({ slug: "b", title: "B", coverImage: cover, deletedAt: trashed }).returning({ id: wikiBooks.id });
    await db.insert(wikiPages).values({ bookId: book, slug: "p", title: "P", content: `<img src="${inPage}">`, deletedAt: trashed });
    const [{ id: other }] = await db.insert(wikiBooks).values({ slug: "o", title: "O" }).returning({ id: wikiBooks.id });
    const [{ id: chapter }] = await db.insert(wikiChapters).values({ bookId: other, slug: "c", title: "C", deletedAt: trashed }).returning({ id: wikiChapters.id });
    await db.insert(wikiPages).values({ bookId: other, chapterId: chapter, slug: "q", title: "Q", content: `<img src="${inChapterPage}">`, deletedAt: trashed });

    await permanentDeleteBook(book);
    expect([stored("wiki/wiki-4-cover.webp"), stored("wiki/wiki-5-d.webp")]).toEqual([false, false]);
    expect((await db.select().from(wikiPages).where(eq(wikiPages.bookId, book))).length).toBe(0);

    await permanentDeleteChapter(chapter);
    expect(stored("wiki/wiki-6-e.webp")).toBe(true);
  });

  it("keeps an image only the Swedish version shows while the page lives, and removes it with the page or its book", async () => {
    const svOnly = upload("wiki/wiki-7-sv.webp");
    const svBook = upload("wiki/wiki-8-sv.webp");
    const [{ id: book }] = await db.insert(wikiBooks).values({ slug: "b", title: "B" }).returning({ id: wikiBooks.id });
    const sv = { titleSv: "Svensk", contentSv: `<p><img src="${svOnly}"></p>` };
    const [{ id: page }] = await db.insert(wikiPages).values({ bookId: book, slug: "p", title: "P", content: "<p>Text.</p>", ...sv }).returning({ id: wikiPages.id });
    // Another page's text without the image is no reason to remove it.
    const [{ id: other }] = await db.insert(wikiPages).values({ bookId: book, slug: "o", title: "O", content: "<p>None.</p>", deletedAt: trashed }).returning({ id: wikiPages.id });
    await permanentDeletePage(other);
    expect(stored("wiki/wiki-7-sv.webp")).toBe(true);
    await db.update(wikiPages).set({ deletedAt: trashed }).where(eq(wikiPages.id, page));
    await permanentDeletePage(page);
    expect(stored("wiki/wiki-7-sv.webp")).toBe(false);

    const [{ id: gone }] = await db.insert(wikiBooks).values({ slug: "g", title: "G", deletedAt: trashed }).returning({ id: wikiBooks.id });
    await db.insert(wikiPages).values({ bookId: gone, slug: "p", title: "P", content: "<p>Text.</p>", titleSv: "Svensk", contentSv: `<img src="${svBook}">`, deletedAt: trashed });
    await permanentDeleteBook(gone);
    expect(stored("wiki/wiki-8-sv.webp")).toBe(false);
  });

  it("counts a file already gone as removed, and removes nothing when the check fails", async () => {
    expect(await removeUnreferencedUploads(["/api/media/wiki/never-there.webp"], uploads())).toEqual(["wiki/never-there.webp"]);
    upload("wiki/wiki-7-f.webp");
    const spy = vi.spyOn(db, "execute").mockRejectedValueOnce(new Error("connection lost"));
    await expect(removeUnreferencedUploads(["/api/media/wiki/wiki-7-f.webp"], uploads())).rejects.toThrow("connection lost");
    spy.mockRestore();
    expect(stored("wiki/wiki-7-f.webp")).toBe(true);
  });

  it("keeps an image that only a page's translation shows, until that page is deleted for good", async () => {
    const inPage = upload("wiki/wiki-9-es.webp");
    const inBook = upload("wiki/wiki-10-es.webp");
    const translated = async (slug: string, image: string): Promise<{ book: number; page: number }> => {
      const [{ id: book }] = await db.insert(wikiBooks).values({ slug, title: "B", deletedAt: trashed }).returning({ id: wikiBooks.id });
      const [{ id: page }] = await db.insert(wikiPages).values({ bookId: book, slug: "p", title: "P", content: "<p>Text.</p>", deletedAt: trashed }).returning({ id: wikiPages.id });
      await db.insert(wikiTranslations).values({ kind: "page", pageId: page, locale: "es", title: "P", content: `<img src="${image}">`, sourceHash: "x" });
      return { book, page };
    };
    const one = await translated("b", inPage);
    const two = await translated("g", inBook);
    expect(await removeUnreferencedUploads([inPage], uploads())).toEqual([]);
    await permanentDeletePage(one.page);
    await permanentDeleteBook(two.book);
    expect([stored("wiki/wiki-9-es.webp"), stored("wiki/wiki-10-es.webp")]).toEqual([false, false]);
  });
});
