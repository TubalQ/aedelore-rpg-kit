import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// The wiki has no loading views. A loading view wraps the page in a
// Suspense boundary: the server then sends the fallback first and the page in a
// hidden part that only JavaScript swaps in, so a reader without JavaScript saw
// "Loading..." only, and once the stream has started the status is 200 whatever
// the layouts that check the address decide (address-status.db.test.ts). Without
// one, the whole page is in the HTML and the layouts answer 404 or 308 first.

const wiki = join(process.cwd(), "src", "app", "wiki");

const loadingViews = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? loadingViews(join(dir, e.name)) : e.name.startsWith("loading.") ? [join(dir, e.name)] : [],
  );

describe("wiki loading views", () => {
  it("are none, so a page is whole in the HTML and its address is checked before anything is sent", () => {
    expect(loadingViews(wiki)).toEqual([]);
    expect(existsSync(join(wiki, "[bookSlug]", "layout.tsx"))).toBe(true);
    expect(existsSync(join(wiki, "[bookSlug]", "[pageSlug]", "layout.tsx"))).toBe(true);
  });
});

// The wiki's own not-found views. A layout's notFound() is caught by the
// not-found view of the segment above it: the book's layout by the wiki's, the
// page's layout by the book's (which also leads back to the book). One in the
// page's own segment would never be reached by its layout.
describe("wiki not-found views", () => {
  it("sit one segment above each layout that checks the address", () => {
    expect(existsSync(join(wiki, "not-found.tsx")), "src/app/wiki/not-found.tsx").toBe(true);
    expect(existsSync(join(wiki, "[bookSlug]", "not-found.tsx")), "src/app/wiki/[bookSlug]/not-found.tsx").toBe(true);
    expect(existsSync(join(wiki, "[bookSlug]", "[pageSlug]", "not-found.tsx")), "src/app/wiki/[bookSlug]/[pageSlug]/not-found.tsx").toBe(false);
  });
});
