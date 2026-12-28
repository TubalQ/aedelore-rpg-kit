import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import loadCustomRoutes from "next/dist/lib/load-custom-routes";
import { modifyRouteRegex } from "next/dist/lib/redirect-status";
import { getPathMatch } from "next/dist/shared/lib/router/utils/path-match";
import nextConfig, { BOOK_HEADERS, BOOK_SOURCE, UPLOADS_HEADERS, UPLOADS_SOURCE } from "../../../next.config";
import { MEDIA_HEADERS } from "./policy";

// The portraits and wiki images that Next serves as static files under
// /uploads get the sandbox /api/media sends, and the rulebook PDF does not.
// The headers are read the way the server reads them (Next's own loader and
// path matcher), since next.config.ts is checked at build and start.

/** Whether a request path gets the uploads headers, matched as Next's router matches a header route. */
const matches = getPathMatch(UPLOADS_SOURCE, { strict: true, removeUnnamedParams: true, regexModifier: (r) => modifyRouteRegex(r), sensitive: false });
const sandboxed = (path: string): boolean => matches(path) !== false;

describe("the headers on /uploads", () => {
  it("are the media headers: a sandbox without scripts, no sniffing, and no embedding from another site", () => {
    expect(Object.fromEntries(UPLOADS_HEADERS.map((h) => [h.key, h.value]))).toEqual(MEDIA_HEADERS);
    expect(MEDIA_HEADERS["content-security-policy"]).toMatch(/default-src 'none'.*sandbox/);
    expect(MEDIA_HEADERS["cross-origin-resource-policy"]).toBe("same-site");
  });

  it("pass Next's check of the config, as the build and next start run it", async () => {
    const routes = await loadCustomRoutes(nextConfig);
    expect(routes.headers).toEqual([
      { source: UPLOADS_SOURCE, headers: UPLOADS_HEADERS },
      { source: BOOK_SOURCE, headers: BOOK_HEADERS },
    ]);
  });

  it("make the landing page's book a download, sandboxed like the rest", () => {
    expect(BOOK_HEADERS).toContainEqual({ key: "content-disposition", value: "attachment" });
    expect(sandboxed("/uploads/book/world.pdf")).toBe(true);
  });

  it.each([
    "/uploads/images/character/2026-11/portrait.webp",
    "/uploads/images/user/2025-09/avatar.png",
    "/uploads/images/wiki/2026-04/map.jpg",
    "/uploads/images/gallery/2025-09/scaled-1680-art.jpg",
    // The same files spelled with escapes, which Next serves too.
    "/uploads/%69mages/wiki/evil.svg",
    "/uploads/images%2Fwiki%2Fevil.svg",
    "/uploads/IMAGES/wiki/evil.svg",
    "/uploads/evil.html",
  ])("cover %s", (path) => {
    expect(sandboxed(path)).toBe(true);
  });

  it("leave the rulebook PDF and the rest of the site alone", () => {
    expect(sandboxed("/uploads/rulebook.pdf")).toBe(false);
    expect(sandboxed("/wiki/rules")).toBe(false);
    expect(sandboxed("/api/media/wiki/map.webp")).toBe(false);
    expect(sandboxed("/uploadsx/images/a.webp")).toBe(false);
  });

  it("are written out in next.config.ts, which imports types only", () => {
    // The image runs `next start` with next.config.ts and no src/ beside it,
    // so an import of app code there would stop the app from starting.
    const source = readFileSync(join(process.cwd(), "next.config.ts"), "utf8");
    const imports = source.split("\n").filter((line) => /^\s*import\b/.test(line));
    expect(imports.length).toBeGreaterThan(0);
    for (const line of imports) expect(line).toMatch(/^import type /);
  });
});
