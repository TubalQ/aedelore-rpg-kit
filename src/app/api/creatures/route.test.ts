import { describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import type { GameTexts } from "@/lib/i18n/game-texts";
import { creatures as creaturesSchema } from "@/lib/schemas/system-data";
import { DEFAULT_SYSTEM, SEED_CREATURES } from "@/systems";

// The bestiary for the session editor, and a creature as an enemy, carry the
// creatures' texts in further languages.

const data = creaturesSchema.parse(await SEED_CREATURES[DEFAULT_SYSTEM]());
const creature = data.creatures[0];
const TEXTS: GameTexts = { creatures: { es: { [creature.name]: "La criatura" } } };
vi.mock("@/lib/db/queries/system-data", () => ({
  getStoredKinds: async () => new Map(),
  getStoredTexts: async () => TEXTS,
  getKind: async () => data,
  getKindUpdatedAt: async () => null,
  bundledKind: async () => undefined,
}));
vi.mock("@/lib/db/queries/users", () => ({ getUserPreferences: async () => ({ locale: "es" }) }));
vi.mock("@/lib/auth/api-auth", () => ({ apiAuth: async () => ({ user: { id: "u" } }), sessionAuth: async () => null }));

const list = await import("./route");
const enemy = await import("./[slug]/enemy/route");

describe("the creatures' texts in further languages", () => {
  it("come with the bestiary", async () => {
    const res = await list.GET(new NextRequest("http://localhost/api/creatures"), {});
    expect(await res.json()).toMatchObject({ texts: TEXTS.creatures });
  });

  it("name an enemy in the caller's language, or in the one asked for", async () => {
    const name = async (query: string): Promise<unknown> => {
      const res = await enemy.GET(new NextRequest(`http://localhost/api/creatures/${creature.slug}/enemy${query}`), { params: Promise.resolve({ slug: creature.slug }) });
      return ((await res.json()) as { name?: unknown }).name;
    };
    expect(await name("")).toBe("La criatura");
    expect(await name("?lang=en")).toBe(creature.name);
  });
});
