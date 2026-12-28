// Server-only by construction (imports the DB client); only imported by the
// root layout. Not marked with the `server-only` package to avoid adding a dep.
import { z } from "zod";
import { bundledKind, getKind, getStoredKinds, getStoredTexts } from "@/lib/db/queries/system-data";
import { CREATURES_KIND, KIND_SCHEMAS, NO_CREATURES, creatures, potions, rules, type Bestiary } from "@/lib/schemas/system-data";
import type { GameTexts, KindTexts } from "@/lib/i18n/game-texts";
import { activeSystem, SYSTEMS, DEFAULT_SYSTEM } from "@/systems";
import type { ArmorDefinition, GameSystem, WeaponsDefinition, PalettesDefinition, PotionsDefinition, RulesDefinition } from "@/systems/types";
import { setSystem } from "@/systems/runtime";
import "@/systems/server-seed";
import { loggableError } from "@/lib/db/loggable-error";
import { CodedHttpError } from "@/lib/api/http-error";

// Server-side loader: assemble the active GameSystem from the `system_data`
// rows, falling back to the bundled JSON per kind when a row is missing (fresh
// DB, or a kind that was never seeded). The bundled system is also the shape
// authority, so a missing/edited kind never crashes a render.

const SYSTEM_ID = process.env.NEXT_PUBLIC_ACTIVE_SYSTEM ?? DEFAULT_SYSTEM;

type Kind = keyof Pick<
  GameSystem,
  | "races"
  | "classes"
  | "religions"
  | "weapons"
  | "armor"
  | "spells"
  | "transforms"
  | "attributes"
  | "theme"
  | "landing"
  | "palettes"
  | "voidCorruption"
  | "rules"
  | "potions"
>;

/** Why a kind is read from the bundled seed: no row, a row its schema refuses, or no database. */
export type SeedReason = "missing" | "invalid" | "unreadable";

/** Where the game reads a kind from now: its stored row, or the bundled seed and why. */
export type KindSource =
  | { kind: string; source: "stored" }
  | { kind: string; source: "seed"; reason: SeedReason; issues: string[] };

/** The stored value of a kind when there is a row its schema accepts, else why the seed is read. */
function storedKind(
  kind: string,
  byKind: Map<string, unknown>,
): { ok: true; value: unknown } | { ok: false; reason: "missing" | "invalid"; issues: string[] } {
  if (!byKind.has(kind)) return { ok: false, reason: "missing", issues: [] };
  const value = byKind.get(kind);
  const check = Object.hasOwn(KIND_SCHEMAS, kind) ? KIND_SCHEMAS[kind].safeParse(value) : undefined;
  if (check && !check.success) {
    return { ok: false, reason: "invalid", issues: check.error.issues.slice(0, 5).map((i) => `${i.path.join(".")}: ${i.message}`) };
  }
  return { ok: true, value };
}

/**
 * Every kind of the active system and where the game reads it from. The
 * reads stay tolerant (a kind without a valid row plays on the seed); this
 * makes that visible to the admin instead of only in the server log.
 */
export async function kindSources(): Promise<KindSource[]> {
  const kinds = Object.keys(KIND_SCHEMAS);
  let byKind: Map<string, unknown>;
  try {
    byKind = await getStoredKinds();
  } catch (e) {
    console.error("[system] could not read system_data for the kind sources", loggableError(e));
    return kinds.map((kind) => ({ kind, source: "seed", reason: "unreadable", issues: [] }));
  }
  return kinds.map((kind): KindSource => {
    const stored = storedKind(kind, byKind);
    return stored.ok ? { kind, source: "stored" } : { kind, source: "seed", reason: stored.reason, issues: stored.issues };
  });
}

// The system assembled from one read of the stored rows: getStoredKinds hands
// out the same Map while its cache holds, so every route (withApi) does not
// check each kind against its schema again. A save clears that cache, and the
// next read is a new Map.
const assembled = new WeakMap<Map<string, unknown>, GameSystem>();

export async function loadActiveSystem(): Promise<GameSystem> {
  // DB not reachable / table missing → use the bundled system unchanged.
  return (await readStoredSystem("using bundled system")) ?? (SYSTEMS[SYSTEM_ID] ?? activeSystem);
}

/**
 * The system as loadActiveSystem assembles it, for /api/game-data: a kind
 * without a valid row still reads the seed (a fresh database), but when the
 * stored rows cannot be read at all this throws 503 gameDataUnavailable
 * instead of answering with the whole seed, so the MCP keeps the copy it has.
 */
export async function loadActiveSystemStrict(): Promise<GameSystem> {
  const system = await readStoredSystem("answering 503");
  if (!system) throw new CodedHttpError(503, "gameDataUnavailable");
  return system;
}

/** The system assembled from the stored rows, or null (logged) when they cannot be read. */
async function readStoredSystem(fallback: string): Promise<GameSystem | null> {
  const base = SYSTEMS[SYSTEM_ID] ?? activeSystem;

  let byKind: Map<string, unknown>;
  let texts: GameTexts;
  try {
    byKind = await getStoredKinds();
    texts = await getStoredTexts();
  } catch (e) {
    console.error(`[system] could not read system_data, ${fallback}`, loggableError(e));
    return null;
  }
  const known = assembled.get(byKind);
  if (known) return known;

  // A stored kind that no longer matches its schema (hand-edited row, old
  // format) falls back to the bundled data instead of crashing every render.
  // The admin sees which kinds do (kindSources, /api/system-admin/sources).
  const pick = <K extends Kind>(kind: K): GameSystem[K] => {
    const stored = storedKind(kind, byKind);
    if (stored.ok) return stored.value as GameSystem[K];
    if (stored.reason === "invalid") console.error(`[system] stored "${kind}" is invalid, using the bundled data`, stored.issues);
    return base[kind];
  };

  const system: GameSystem = {
    id: base.id,
    name: base.name,
    races: pick("races"),
    classes: pick("classes"),
    religions: pick("religions"),
    weapons: withSeedWeaponFields(pick("weapons"), base.weapons),
    armor: withSeedArmorFields(pick("armor"), base.armor),
    spells: pick("spells"),
    transforms: pick("transforms"),
    attributes: pick("attributes"),
    theme: pick("theme"),
    landing: pick("landing"),
    palettes: palettesOrSeed(pick("palettes"), base.palettes),
    voidCorruption: pick("voidCorruption"),
    rules: pick("rules"),
    potions: pick("potions"),
    texts,
  };
  assembled.set(byKind, system);
  return system;
}

// The browser holds no seed (runtime.ts): it reads exactly the system the
// root layout assembles here. So the fallbacks for what an older row lacks sit
// here, once, instead of in the domain modules: the armor fields added after
// the kind (rows saved by a version from before them, or by a rollback's
// editor), and the palettes when the stored kind has none.

/** The stored armor kind, with the seed's body part labels, weight labels and wear slots where it has none. */
function withSeedArmorFields(armor: ArmorDefinition, seed: ArmorDefinition): ArmorDefinition {
  if (armor.bodyPartLabels && armor.weightLabels && armor.wearSlots) return armor;
  return {
    ...armor,
    ...(armor.bodyPartLabels || !seed.bodyPartLabels ? {} : { bodyPartLabels: seed.bodyPartLabels }),
    ...(armor.weightLabels || !seed.weightLabels ? {} : { weightLabels: seed.weightLabels }),
    ...(armor.wearSlots || !seed.wearSlots ? {} : { wearSlots: seed.wearSlots }),
  };
}

/** The stored weapons kind, with the seed's type labels where it has none. */
function withSeedWeaponFields(weapons: WeaponsDefinition, seed: WeaponsDefinition): WeaponsDefinition {
  if (weapons.typeLabels || !seed.typeLabels) return weapons;
  return { ...weapons, typeLabels: seed.typeLabels };
}

/** The stored palettes, or the seed's when the stored kind holds none. */
function palettesOrSeed(palettes: PalettesDefinition, seed: PalettesDefinition): PalettesDefinition {
  return Object.keys(palettes).length > 0 ? palettes : seed;
}

/**
 * API routes do not run the root layout, so the domain modules (RACES,
 * CLASSES, ...) would still point at the bundled seed there. withApi calls
 * this before every route, so a route sees the live, admin-edited
 * system without asking for it.
 */
export async function activateLiveSystem(): Promise<void> {
  // A read that fails leaves the system active before: the live one of an
  // earlier request (concurrent requests share it, one failed read must not
  // swap the seed in under them), or the seed in a process that never read.
  const system = await readStoredSystem("keeping the active system");
  if (system) setSystem(system);
}

/**
 * The active system's creatures kind (the bestiary's values): the stored row,
 * read tolerantly (a bad field takes its default, a creature without slug or
 * name is left out), or the bundled seed when there is no row, the row is no
 * object, or the database cannot be read. Kept out of GameSystem, see
 * SEED_CREATURES. With its texts in the languages the kind has no fields for.
 */
export async function loadCreatures(): Promise<Bestiary> {
  return readCreatures(false);
}

/**
 * The creatures as loadCreatures reads them, for /api/game-data: a missing or
 * invalid row still reads the seed, but a database that cannot be read throws
 * 503 gameDataUnavailable (see loadActiveSystemStrict).
 */
export async function loadCreaturesStrict(): Promise<Bestiary> {
  return readCreatures(true);
}

async function readCreatures(strict: boolean): Promise<Bestiary> {
  let stored: unknown;
  let texts: KindTexts | undefined;
  try {
    stored = await getKind(CREATURES_KIND);
    texts = (await getStoredTexts())[CREATURES_KIND];
  } catch (e) {
    console.error(`[system] could not read the creatures kind, ${strict ? "answering 503" : "using the bundled seed"}`, loggableError(e));
    if (strict) throw new CodedHttpError(503, "gameDataUnavailable");
    stored = undefined;
  }
  const parsed = creatures.safeParse(stored);
  if (parsed.success) return { ...parsed.data, texts };
  if (stored !== undefined) {
    console.error("[system] stored creatures kind is invalid, using the bundled seed", parsed.error.issues.slice(0, 5));
  }
  const seed = creatures.safeParse(await bundledKind(CREATURES_KIND));
  return seed.success ? { ...seed.data, texts } : NO_CREATURES;
}

/** Of the creatures kind, only the wiki book of its pages, read as readCreatures reads it. */
const CreaturesBook = z.object({ wiki: creatures.shape.wiki });

/**
 * The wiki book the creatures' pages are in, as loadCreatures would give it,
 * without reading the whole kind: the stored row's (from the cached rows),
 * else the bundled seed's, else none (""). For the wiki page, which reads the
 * creatures only for a page in that book or with a creature's stat row.
 */
export async function loadCreatureWikiBook(): Promise<string> {
  let stored: unknown;
  try {
    stored = await getKind(CREATURES_KIND);
  } catch (e) {
    console.error("[system] could not read the creatures kind for its wiki book, using the bundled seed", loggableError(e));
    stored = undefined;
  }
  const own = CreaturesBook.safeParse(stored);
  if (own.success) return own.data.wiki.book;
  const seed = CreaturesBook.safeParse(await bundledKind(CREATURES_KIND));
  return seed.success ? seed.data.wiki.book : "";
}

/**
 * The active system's rules block (the bounds of the character values, the
 * XP cap): the stored row when its schema accepts it, else the bundled seed, as
 * loadActiveSystem reads it. For query code and routes that check a write
 * without loading the whole system.
 */
export async function loadRules(): Promise<RulesDefinition> {
  const base = (SYSTEMS[SYSTEM_ID] ?? activeSystem).rules;
  let stored: unknown;
  try {
    stored = await getKind("rules");
  } catch (e) {
    console.error("[system] could not read the rules kind, using the bundled seed", loggableError(e));
    return base;
  }
  const parsed = rules.safeParse(stored);
  if (parsed.success) {
    // A row saved by code that did not know rests (a rollback) lost its
    // rest block, and the sheet has no rest buttons until an admin puts it back.
    if (base.rest && !parsed.data.rest) console.error("[system] the stored rules kind has no rest block while the seed has one: the sheet has no rest buttons until it is restored in /system-admin");
    return parsed.data;
  }
  if (stored !== undefined) console.error("[system] stored rules kind is invalid, using the bundled seed", parsed.error.issues.slice(0, 5));
  return base;
}

/**
 * The active system's potions: the stored row when its schema accepts
 * it, else the bundled seed, as loadActiveSystem reads it. For routes that
 * check a character write against the potions' caps without loading the
 * whole system.
 */
export async function loadPotions(): Promise<PotionsDefinition> {
  const base = (SYSTEMS[SYSTEM_ID] ?? activeSystem).potions;
  let stored: unknown;
  try {
    stored = await getKind("potions");
  } catch (e) {
    console.error("[system] could not read the potions kind, using the bundled seed", loggableError(e));
    return base;
  }
  const parsed = potions.safeParse(stored);
  if (parsed.success) return parsed.data;
  if (stored !== undefined) console.error("[system] stored potions kind is invalid, using the bundled seed", parsed.error.issues.slice(0, 5));
  return base;
}
