import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

type Editions = Record<string, { file: string; cover: string; pages: number; sizeMb: number; version: string; samples: string[]; sheet?: { file: string; sizeMb: number } }>;
const state = vi.hoisted(() => ({ root: "", file: "book.pdf" as string | undefined, fileSv: undefined as string | undefined, editions: undefined as Editions | undefined }));
const count = vi.hoisted(() => vi.fn(async (_lang: string) => {}));
vi.mock("@/lib/auth/api-auth", () => ({ sessionAuth: async () => null, apiAuth: async () => null }));
vi.mock("@/lib/api/uploads-dir", () => ({ uploadsDir: () => state.root }));
vi.mock("@/lib/db/queries/book-downloads", () => ({ countBookDownload: count }));
vi.mock("@/systems/load", () => ({ loadActiveSystem: async () => ({ landing: { book: state.file === undefined ? undefined : { file: state.file, fileSv: state.fileSv, editions: state.editions } } }) }));

const { GET } = await import("./route");

state.root = mkdtempSync(join(tmpdir(), "book-"));
mkdirSync(join(state.root, "book"));
writeFileSync(join(state.root, "book", "book.pdf"), "%PDF-test");
writeFileSync(join(state.root, "book", "bok.pdf"), "%PDF-prov");
writeFileSync(join(state.root, "book", "libro.pdf"), "%PDF-es");
writeFileSync(join(state.root, "book", "sheet.pdf"), "%PDF-sheet");
writeFileSync(join(state.root, "book", "hoja.pdf"), "%PDF-hoja");
writeFileSync(join(state.root, "secret.pdf"), "secret");
afterAll(() => rmSync(state.root, { recursive: true }));

const ask = (method = "GET", query = ""): Promise<Response> => GET(new NextRequest(`http://localhost/api/book${query}`, { method }), undefined);

beforeEach(() => {
  state.file = "book.pdf";
  state.fileSv = undefined;
  state.editions = undefined;
  count.mockReset().mockResolvedValue(undefined);
});

describe("GET /api/book", () => {
  it("counts the download once and leads to the file", async () => {
    const res = await ask();
    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toBe("/uploads/book/book.pdf");
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(count).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["?lang=sv", "bok.pdf", "bok.pdf", "sv"],
    ["?lang=en", "bok.pdf", "book.pdf", "en"],
    ["", "bok.pdf", "book.pdf", "en"],
    ["?lang=es", "bok.pdf", "book.pdf", "en"],
    ["?lang=xx", "bok.pdf", "book.pdf", "en"],
    ["?lang=sv", undefined, "book.pdf", "en"],
  ])("with %j and the Swedish book %j leads to %s, counted as %s", async (query, fileSv, file, lang) => {
    state.fileSv = fileSv;
    expect((await ask("GET", query)).headers.get("location")).toBe(`/uploads/book/${file}`);
    expect(count).toHaveBeenCalledWith(lang);
  });

  describe("with editions", () => {
    const edition = (file: string, sheet?: string) => ({ file, cover: "/c.webp", pages: 1, sizeMb: 1, version: "2026-12-20", samples: [], ...(sheet && { sheet: { file: sheet, sizeMb: 1 } }) });
    beforeEach(() => {
      state.fileSv = "bok.pdf";
      state.editions = { en: edition("book.pdf", "sheet.pdf"), sv: edition("bok.pdf"), es: edition("libro.pdf", "hoja.pdf") };
    });

    it.each([
      ["?lang=es", "libro.pdf", "es"],
      ["?lang=sv", "bok.pdf", "sv"],
      ["?lang=en", "book.pdf", "en"],
      ["", "book.pdf", "en"],
      ["?lang=xx", "book.pdf", "en"],
    ])("with %j leads to the edition %s, counted as %s", async (query, file, lang) => {
      expect((await ask("GET", query)).headers.get("location")).toBe(`/uploads/book/${file}`);
      expect(count).toHaveBeenCalledWith(lang);
    });

    it("gives a language without an edition the English one", async () => {
      state.editions = { en: edition("book.pdf"), sv: edition("bok.pdf") };
      expect((await ask("GET", "?lang=es")).headers.get("location")).toBe("/uploads/book/book.pdf");
      expect(count).toHaveBeenCalledWith("en");
    });

    it("leads to the edition's character sheet with sheet=1, and does not count it", async () => {
      expect((await ask("GET", "?lang=es&sheet=1")).headers.get("location")).toBe("/uploads/book/hoja.pdf");
      expect((await ask("GET", "?sheet=1")).headers.get("location")).toBe("/uploads/book/sheet.pdf");
      expect(count).not.toHaveBeenCalled();
    });

    it("answers 404 for the sheet of an edition without one, and for a sheet outside uploads/book", async () => {
      expect((await ask("GET", "?lang=sv&sheet=1")).status).toBe(404);
      state.editions = { en: edition("book.pdf", "../secret.pdf") };
      expect((await ask("GET", "?sheet=1")).status).toBe(404);
      expect(count).not.toHaveBeenCalled();
    });
  });

  it("has no character sheet without editions", async () => {
    expect((await ask("GET", "?sheet=1")).status).toBe(404);
    expect(count).not.toHaveBeenCalled();
  });

  it("does not count HEAD", async () => {
    expect((await ask("HEAD")).status).toBe(307);
    expect(count).not.toHaveBeenCalled();
  });

  it("leads to the file also when the number cannot be saved", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    count.mockRejectedValue(new Error("no database"));
    expect((await ask()).status).toBe(307);
    expect(log).toHaveBeenCalled();
    log.mockRestore();
  });

  it.each([undefined, "missing.pdf", "../secret.pdf"])("answers 404 and counts nothing for %j", async (file) => {
    state.file = file;
    expect((await ask()).status).toBe(404);
    expect(count).not.toHaveBeenCalled();
  });
});
