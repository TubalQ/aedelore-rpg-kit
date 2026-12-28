import { expect, it, vi } from "vitest";
import { modifyRouteRegex } from "next/dist/lib/redirect-status";
import { getPathMatch } from "next/dist/shared/lib/router/utils/path-match";

vi.mock("@/lib/seo/origin", () => ({ siteOrigin: async () => "https://example.org" }));
const { default: robots } = await import("./robots");

it("keeps search engines out of the wiki's search in every language", async () => {
  const { rules } = await robots();
  const disallow = Array.isArray(rules) ? [] : rules.disallow;
  expect([...(disallow ?? [])].sort()).toEqual(["/api/", "/es/wiki/search", "/sv/wiki/search", "/uploads/book/*.pdf", "/wiki/search"]);
});

it("keeps crawlers away from the book's files but not from its page or pictures", async () => {
  const { rules } = await robots();
  if (Array.isArray(rules)) throw new Error("one rule expected");
  expect(rules.allow).toEqual(["/api/media/"]);
  expect(rules.disallow).toContain("/api/");
  expect(rules.disallow).toContain("/uploads/book/*.pdf");
});

/** Whether next.config gives a path the book's headers (download, noindex), as Next's router matches a header route (src/lib/csp/upload-headers.test.ts). */
async function bookHeadersOn(): Promise<(path: string) => boolean> {
  const { BOOK_SOURCE } = await import("../../next.config");
  const match = getPathMatch(BOOK_SOURCE, { strict: true, removeUnnamedParams: true, regexModifier: (r) => modifyRouteRegex(r), sensitive: false });
  return (path) => match(path) !== false;
}

/** Whether robots.txt keeps crawlers from a path, read the way they read it: a prefix, "*" any run of characters. */
async function crawlersKeptFrom(): Promise<(path: string) => boolean> {
  const { rules } = await robots();
  if (Array.isArray(rules)) throw new Error("one rule expected");
  const pdfRule = [...(rules.disallow ?? [])].find((rule) => rule.startsWith("/uploads/book/"));
  if (!pdfRule) throw new Error("no rule for the book's files");
  const blocked = new RegExp(`^${pdfRule.replace(/[.]/g, "\\.").replace(/\*/g, ".*")}`);
  return (path) => blocked.test(path);
}

it("covers every book file a new language or edition can have", async () => {
  const { BookFileSchema } = await import("@/lib/schemas/system-data");
  const marked = await bookHeadersOn();
  const blocked = await crawlersKeptFrom();
  for (const name of ["world-book-de.pdf", "character-sheet-fr.pdf", "Book_2.pdf"]) {
    expect(BookFileSchema.safeParse(name).success).toBe(true);
    // /api/book sends the reader to this address, and next.config marks it noindex.
    const path = `/uploads/book/${name}`;
    expect(marked(path)).toBe(true);
    expect(blocked(path)).toBe(true);
  }
});

it("leaves the book's sample pages to be shown and found, like the rest of its page", async () => {
  const marked = await bookHeadersOn();
  const blocked = await crawlersKeptFrom();
  // The landing's "look inside" pictures (landing.json), and any other file there that is no PDF.
  for (const path of ["/uploads/book/pages/x.webp", "/uploads/book/pages/en-1.webp", "/uploads/book/cover.webp"]) {
    expect(marked(path)).toBe(false);
    expect(blocked(path)).toBe(false);
  }
});
