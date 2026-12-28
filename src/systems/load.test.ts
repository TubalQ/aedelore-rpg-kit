import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { KIND_SCHEMAS, NO_CREATURES } from "@/lib/schemas/system-data";
import { activeSystem } from "@/systems";
import { setSystem } from "@/systems/runtime";
import type { GameTexts } from "@/lib/i18n/game-texts";
import { tBodyPart } from "@/lib/i18n/game-terms";
import { getWearSlots } from "@/lib/domain/wear-slots";
import { pickDefaultThemeId, resolvePalettes } from "@/lib/domain/themes";

// The loader falls back to the bundled seed per kind, and kindSources says
// which kinds do and why. Both go through the same check, so the admin
// sees exactly the kinds the game plays on the seed.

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

const { kindSources, loadActiveSystem, loadCreatures } = await import("./load");

beforeEach(() => {
  db.rows = new Map();
  db.texts = {};
  db.fail = false;
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
  setSystem(activeSystem);
});

describe("the texts in further languages", () => {
  it("come with the data: the system's with the system, the creatures' with the bestiary", async () => {
    db.rows.set("creatures", { ...NO_CREATURES, morales: [{ id: "high" }] });
    db.texts = { races: { es: { Dwarf: "Enano" } }, creatures: { es: { Wolf: "Lobo" } } };
    expect((await loadActiveSystem()).texts).toEqual(db.texts);
    expect((await loadCreatures()).texts).toEqual({ es: { Wolf: "Lobo" } });
    // The data itself is as it was.
    expect((await loadActiveSystem()).races).toEqual(activeSystem.races);
  });
});

describe("kindSources", () => {
  it("lists every kind, and one without a row as read from the seed", async () => {
    db.rows.set("races", activeSystem.races);
    const sources = await kindSources();
    expect(sources.map((s) => s.kind)).toEqual(Object.keys(KIND_SCHEMAS));
    expect(sources.find((s) => s.kind === "races")).toEqual({ kind: "races", source: "stored" });
    expect(sources.find((s) => s.kind === "voidCorruption")).toEqual({ kind: "voidCorruption", source: "seed", reason: "missing", issues: [] });
  });

  it("names a row its schema refuses, with the issues, and the game reads the seed for it", async () => {
    db.rows.set("races", { names: "Dwarf" });
    const races = (await kindSources()).find((s) => s.kind === "races");
    expect(races).toMatchObject({ source: "seed", reason: "invalid" });
    expect(races?.source === "seed" && races.issues.length).toBeGreaterThan(0);
    expect((await loadActiveSystem()).races).toEqual(activeSystem.races);
  });

  it("says every kind is read from the seed when the database cannot be read", async () => {
    db.fail = true;
    const sources = await kindSources();
    expect(sources.every((s) => s.source === "seed" && s.reason === "unreadable")).toBe(true);
    expect(await loadActiveSystem()).toEqual(activeSystem);
  });
});

describe("loadActiveSystem", () => {
  it("reads a valid stored row before the seed", async () => {
    const voidCorruption = { stages: [] };
    db.rows.set("voidCorruption", voidCorruption);
    expect((await loadActiveSystem()).voidCorruption).toEqual(voidCorruption);
    expect((await kindSources()).find((s) => s.kind === "voidCorruption")).toEqual({ kind: "voidCorruption", source: "stored" });
  });

  // The browser holds no seed (runtime.ts), so what an older row lacks is
  // filled in here, and the sheet reads the seed's through the live system.
  it("gives an armor row saved without the body part labels and wear slots (a rollback's editor) the seed's", async () => {
    const { bodyPartLabels: _labels, wearSlots: _slots, ...armor } = activeSystem.armor;
    db.rows.set("armor", armor);
    const system = await loadActiveSystem();
    expect((await kindSources()).find((s) => s.kind === "armor")).toEqual({ kind: "armor", source: "stored" });
    expect(system.armor.bodyPartLabels).toEqual(activeSystem.armor.bodyPartLabels);
    expect(system.armor.wearSlots).toEqual(activeSystem.armor.wearSlots);
    setSystem(system);
    expect(getWearSlots()).toEqual(activeSystem.armor.wearSlots ?? []);
    for (const part of activeSystem.armor.bodyParts) {
      const label = activeSystem.armor.bodyPartLabels?.[part];
      expect(tBodyPart(part, "sv")).toBe(label?.labelSv ?? part);
      expect(tBodyPart(part, "en")).toBe(label?.labelEn ?? part);
    }
  });

  it("keeps the body part labels and wear slots an armor row has", async () => {
    const armor = { ...activeSystem.armor, bodyPartLabels: { head: { labelEn: "Helm" } }, wearSlots: [{ name: "ring", limit: 2 }] };
    db.rows.set("armor", armor);
    expect((await loadActiveSystem()).armor).toEqual(armor);
  });

  it("gives a weapons row saved without type labels the seed's", async () => {
    const { typeLabels: _labels, ...weapons } = activeSystem.weapons;
    db.rows.set("weapons", weapons);
    expect((await loadActiveSystem()).weapons.typeLabels).toEqual(activeSystem.weapons.typeLabels);
  });

  it("keeps the type labels a weapons row has", async () => {
    const own = { ...activeSystem.weapons, typeLabels: { Ranged: { labelSv: "Skjutvapen" } } };
    db.rows.set("weapons", own);
    expect((await loadActiveSystem()).weapons).toEqual(own);
  });

  it("gives an armor row saved without weight labels the seed's, and keeps a row's own", async () => {
    const { weightLabels: _labels, ...armor } = activeSystem.armor;
    db.rows.set("armor", armor);
    expect((await loadActiveSystem()).armor.weightLabels).toEqual(activeSystem.armor.weightLabels);
  });

  it("keeps the weight labels an armor row has", async () => {
    const own = { ...activeSystem.armor, weightLabels: { Heavy: { labelSv: "Svår" } } };
    db.rows.set("armor", own);
    expect((await loadActiveSystem()).armor.weightLabels).toEqual(own.weightLabels);
  });

  it("gives a stored palettes kind without palettes the seed's, with the seed's default palette", async () => {
    db.rows.set("palettes", {});
    const palettes = resolvePalettes((await loadActiveSystem()).palettes);
    expect(palettes).toBe(activeSystem.palettes);
    expect(Object.hasOwn(palettes, pickDefaultThemeId(palettes))).toBe(true);
  });

  it("keeps stored palettes", async () => {
    const palettes = { mine: { label: "Mine", description: "", colors: { "bg-base": "#000000" } } };
    db.rows.set("palettes", palettes);
    expect((await loadActiveSystem()).palettes).toEqual(palettes);
  });
});

describe("the strict loaders behind /api/game-data", () => {
  it("throw 503 gameDataUnavailable when the stored rows cannot be read, where the lenient ones give the seed", async () => {
    const { loadActiveSystemStrict, loadCreaturesStrict, loadCreatures } = await import("./load");
    db.fail = true;
    await expect(loadActiveSystemStrict()).rejects.toMatchObject({ status: 503, code: "gameDataUnavailable" });
    expect(await loadActiveSystem()).toEqual(activeSystem);
    await expect(loadCreaturesStrict()).rejects.toMatchObject({ status: 503, code: "gameDataUnavailable" });
    await expect(loadCreatures()).resolves.toBeDefined();
  });

  it("read the seed for a kind without a row, as on a fresh database", async () => {
    const { loadActiveSystemStrict } = await import("./load");
    expect((await loadActiveSystemStrict()).voidCorruption).toEqual(activeSystem.voidCorruption);
  });
});
