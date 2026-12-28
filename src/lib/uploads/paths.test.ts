import { describe, expect, it } from "vitest";
import { isRemovableUpload, uploadPathsIn } from "./paths";

describe("upload addresses in stored text", () => {
  it("finds /api/media and /uploads addresses in jsonb text and wiki HTML, each once, without query or anchor", () => {
    const data = JSON.stringify({ avatarImage: "/api/media/images/character/2026-11/char-1-abc.webp", notes: "see /uploads/images/character/2026-11/char-1-abc.webp" });
    expect(uploadPathsIn(data)).toEqual(["images/character/2026-11/char-1-abc.webp"]);
    const html = '<p><img src="/api/media/wiki/wiki-1-a.webp?v=2" alt=""><a href="/uploads/images/gallery/2025-09/map.webp#x">map</a></p>';
    expect(uploadPathsIn(html)).toEqual(["wiki/wiki-1-a.webp", "images/gallery/2025-09/map.webp"]);
    expect(uploadPathsIn('<img src="https://example.org/api/media/wiki/w%20b.webp">')).toEqual(["wiki/w b.webp"]);
  });

  it("skips an address that climbs out of its folder or hides a different path", () => {
    for (const bad of ["/api/media/images/character/../wiki/x.webp", "/uploads/../secret", "/api/media/wiki//x.webp", "/api/media/wiki/./x.webp", "/api/media/%2e%2e/x", "/api/media/%zz"]) {
      expect(uploadPathsIn(bad)).toEqual([]);
    }
  });

  it("lets only portraits and wiki images go, never the imported gallery, covers or the PDF", () => {
    expect(isRemovableUpload("images/character/2026-11/char-1.webp")).toBe(true);
    expect(isRemovableUpload("wiki/wiki-1.webp")).toBe(true);
    expect(isRemovableUpload("images/wiki/2026-04/old-tower.webp")).toBe(true);
    for (const kept of ["images/gallery/2025-09/harbor-map.webp", "images/cover_book/2025-05/x.webp", "images/system/2026-01/x.webp", "images/user/2025-09/x.webp", "book.pdf", "wiki/"]) {
      expect(isRemovableUpload(kept)).toBe(false);
    }
  });
});

describe("the tables searched for references", () => {
  it("names every table of the schema as holding upload addresses or not, so a new table is not missed", async () => {
    const { getTableName, isTable } = await import("drizzle-orm");
    const schema = await import("@/lib/db/schema");
    const { REFERENCE_TABLES, NON_REFERENCE_TABLES } = await import("./paths");
    const all = Object.values(schema).filter((v) => isTable(v)).map((t) => getTableName(t)).sort();
    expect([...REFERENCE_TABLES, ...NON_REFERENCE_TABLES].sort()).toEqual(all);
  });
});
