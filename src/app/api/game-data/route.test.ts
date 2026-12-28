import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { activeSystem } from "@/systems";
import type { GameTexts } from "@/lib/i18n/game-texts";

// The MCP keeps its copy of the game data when a fetch fails, and takes
// whatever a 200 carries. So the route answers 503 with a code when the
// stored game data cannot be read, never the bundled seed; a database that
// simply has no rows yet (a fresh install) is served from the seed.

const db = vi.hoisted(() => ({ rows: new Map<string, unknown>(), texts: {} as GameTexts, fail: false }));
vi.mock("@/lib/db/queries/system-data", () => ({
  getStoredKinds: async () => {
    if (db.fail) throw new Error("database down");
    return db.rows;
  },
  getStoredTexts: async () => db.texts,
  getKind: async (kind: string) => {
    if (db.fail) throw new Error("database down");
    return db.rows.get(kind);
  },
  bundledKind: async () => undefined,
}));
vi.mock("@/lib/auth/api-auth", () => ({ apiAuth: async () => null, sessionAuth: async () => null }));

const { GET } = await import("./route");

const get = async (): Promise<{ status: number; body: Record<string, unknown> }> => {
  const res = await GET(new NextRequest("http://localhost/api/game-data"), {});
  return { status: res.status, body: (await res.json()) as Record<string, unknown> };
};

beforeEach(() => {
  db.rows = new Map();
  db.texts = {};
  db.fail = false;
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

describe("GET /api/game-data", () => {
  it("answers 503 gameDataUnavailable, without game data, when the stored rows cannot be read", async () => {
    db.fail = true;
    const { status, body } = await get();
    expect(status).toBe(503);
    expect(body.code).toBe("gameDataUnavailable");
    expect(typeof body.error).toBe("string");
    expect(body).not.toHaveProperty("weapons");
  });

  it("serves the seed for kinds that have no row yet, as on a fresh database", async () => {
    const { status, body } = await get();
    expect(status).toBe(200);
    expect(body.voidCorruption).toEqual({ stages: activeSystem.voidCorruption.stages });
  });

  it("gives the void stages' texts in further languages for the MCP's wiki tables, and no other kind's", async () => {
    db.texts = { voidCorruption: { es: { Price: "Precio" } }, creatures: { es: { Wolf: "Lobo" } }, races: { es: { Dwarf: "Enano" } } };
    const { body } = await get();
    expect(body.voidCorruption).toEqual({ stages: activeSystem.voidCorruption.stages, texts: { es: { Price: "Precio" } } });
    expect(JSON.stringify(body)).not.toMatch(/Lobo|Enano/);
  });

  it("serves a stored row before the seed", async () => {
    const voidCorruption = { stages: [] };
    db.rows.set("voidCorruption", voidCorruption);
    const { status, body } = await get();
    expect(status).toBe(200);
    expect(body.voidCorruption).toEqual(voidCorruption);
  });
});
