import { config } from "../config.js";
import { logger } from "../logger.js";
import type { GameDataCache, PotionEntry, RulesSubset, VoidStage, VoidStageTexts } from "./types.js";
import { readCreatures } from "./creatures.js";
import { checkContracts } from "./contracts.js";

// Game data is read LIVE from the app's public /api/game-data endpoint (the same
// data shown on the landing page / character creation), NOT from static files.
// This is the single source of truth: an admin edit in /system-admin reaches the
// MCP tools on the next background refresh - no export step, no MCP restart.

let cache: GameDataCache | null = null;
const REFRESH_MS = 60_000;

const EMPTY_ATTRIBUTES: GameDataCache["attributes"] = {
  attributeNames: [],
  skillNames: [],
  attributes: {},
  skills: {},
  freePointsTotal: 7,
  maxPointsPerField: 3,
  maxThirdEye: 3,
};

const FETCH_TIMEOUT_MS = 10_000;
const BOOT_ATTEMPTS = 6;
let loadedAt = 0;
let refreshing = false;

const isRecord = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === "object" && !Array.isArray(v);
const hasArray = (v: unknown, key: string): boolean => isRecord(v) && Array.isArray(v[key]);

// A 200 with a partial payload must never replace a good cache: tools index
// into these structures directly (gameData.weapons.weapons.find, ...).
function assertShape(raw: Record<string, unknown>): void {
  const problems = [
    hasArray(raw.weapons, "weapons") ? "" : "weapons.weapons",
    hasArray(raw.armor, "armor") ? "" : "armor.armor",
    isRecord(raw.spells) ? "" : "spells",
    hasArray(raw.races, "names") ? "" : "races.names",
    hasArray(raw.classes, "names") ? "" : "classes.names",
    hasArray(raw.religions, "names") ? "" : "religions.names",
  ].filter(Boolean);
  if (problems.length) throw new Error(`game data missing: ${problems.join(", ")}`);
}

async function fetchGameData(): Promise<GameDataCache> {
  const res = await fetch(`${config.API_URL}/api/game-data`, {
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`GET /api/game-data -> ${res.status}`);
  const raw = (await res.json()) as Record<string, unknown>;
  assertShape(raw);
  const armor = (raw.armor ?? {}) as GameDataCache["armor"];
  return {
    weapons: raw.weapons as GameDataCache["weapons"],
    armor,
    // shields live inside armor; expose them at the top level too (API parity
    // with the old file loader's derived `shields`).
    shields: (armor.shields ?? []) as GameDataCache["shields"],
    spells: raw.spells as GameDataCache["spells"],
    races: raw.races as GameDataCache["races"],
    classes: raw.classes as GameDataCache["classes"],
    religions: raw.religions as GameDataCache["religions"],
    attributes: (raw.attributes ?? EMPTY_ATTRIBUTES) as GameDataCache["attributes"],
    // An app from before the Void corruption stages sends none: no meter.
    voidCorruption: { stages: voidStages(raw.voidCorruption), texts: voidStageTexts(raw.voidCorruption) },
    creatures: readCreatures(raw.creatures),
    potions: readPotions(raw.potions),
    rules: readRules(raw.rules),
  };
}

const str = (v: unknown): string => (typeof v === "string" ? v : "");

/** A potion's use block: an HP roll and Arcana, each none when missing or not readable. */
function readPotionUse(raw: unknown): NonNullable<PotionEntry["use"]> {
  if (!isRecord(raw)) return { hpDice: "", arcana: 0 };
  const arcana = Number(raw.arcana);
  return { hpDice: str(raw.hpDice).trim(), arcana: Number.isInteger(arcana) && arcana > 0 ? arcana : 0 };
}

/** The potions with the fields the tools read; one without an id is left out. */
export function readPotions(raw: unknown): PotionEntry[] {
  if (!isRecord(raw) || !Array.isArray(raw.potions)) return [];
  return raw.potions.flatMap((p): PotionEntry[] => {
    if (!isRecord(p) || !str(p.id)) return [];
    const max = Number(p.max);
    return [
      {
        id: str(p.id),
        name: str(p.name) || str(p.id),
        labelEn: str(p.labelEn) || undefined,
        effect: str(p.effect),
        onlyClasses: Array.isArray(p.onlyClasses) ? p.onlyClasses.filter((c): c is string => typeof c === "string") : [],
        max: Number.isInteger(max) && max > 0 ? max : 0,
        use: readPotionUse(p.use),
      },
    ];
  });
}

/** The rest and steal values the tools read; what is missing reads as off or empty. */
export function readRules(raw: unknown): RulesSubset {
  const rules = isRecord(raw) ? raw : {};
  const rest = isRecord(rules.rest) ? rules.rest : {};
  const note = (kind: unknown): string => (isRecord(kind) ? str(kind.note) : "");
  const steal = isRecord(rules.steal) ? rules.steal : {};
  const minutes = Number(steal.bagOpenMinutes);
  return {
    rest: { dmReleasesLong: rest.dmReleasesLong === true, shortNote: note(rest.short), longNote: note(rest.long) },
    steal: { bagOpenMinutes: Number.isFinite(minutes) && minutes > 0 ? minutes : null },
  };
}

/** A potion's English name: its label, else its name. */
export function potionLabel(p: Pick<PotionEntry, "name" | "labelEn">): string {
  return p.labelEn || p.name;
}

/**
 * The stages with the fields the tools read (the Swedish texts for a wiki page
 * read in Swedish). A stage keeps its place even with a field missing (step n
 * is the n-th stage), with that field empty.
 */
export function voidStages(raw: unknown): VoidStage[] {
  if (!isRecord(raw) || !Array.isArray(raw.stages)) return [];
  return raw.stages.map((s, i) => {
    const r = isRecord(s) ? s : {};
    return {
      name: str(r.name) || `Stage ${i + 1}`,
      labelEn: str(r.labelEn) || undefined,
      labelSv: str(r.labelSv) || undefined,
      description: str(r.description),
      descriptionSv: str(r.descriptionSv) || undefined,
      boon: str(r.boon),
      boonSv: str(r.boonSv) || undefined,
      bonuses: Array.isArray(r.bonuses) ? r.bonuses.filter((b): b is string => typeof b === "string" && b.trim() !== "") : [],
      abilityName: str(r.abilityName),
      abilityNameSv: str(r.abilityNameSv) || undefined,
      ability: str(r.ability),
      abilitySv: str(r.abilitySv) || undefined,
      price: str(r.price),
      priceSv: str(r.priceSv) || undefined,
      gmTakesOver: r.gmTakesOver === true,
    };
  });
}

/** The stages' texts in further languages, per language by the English text; an app from before them sends none. */
export function voidStageTexts(raw: unknown): VoidStageTexts {
  const texts = isRecord(raw) && isRecord(raw.texts) ? raw.texts : {};
  return Object.fromEntries(
    Object.entries(texts).map(([lang, own]) => [
      lang,
      Object.fromEntries(Object.entries(isRecord(own) ? own : {}).filter((e): e is [string, string] => typeof e[1] === "string" && e[1].trim() !== "")),
    ]),
  );
}

/**
 * Fetch game data once at boot (throws if the app is unreachable - same
 * fail-fast as the old file loader) and then refresh it in the background so
 * live edits reach the tools without a restart. Reads via getGameData() stay
 * synchronous, so no tool code changes.
 */
export async function loadGameData(): Promise<GameDataCache> {
  // The app may still be starting when the pod comes up: retry with backoff
  // before giving up (systemd then restarts the container).
  for (let attempt = 1; ; attempt++) {
    try {
      cache = await fetchGameData();
      loadedAt = Date.now();
      break;
    } catch (err) {
      if (attempt >= BOOT_ATTEMPTS) throw err;
      const delay = 1000 * 2 ** attempt;
      logger.warn({ err, attempt, delayMs: delay }, "Game data not available yet, retrying");
      await new Promise((resolve) => setTimeout(resolve, delay));
    }
  }
  const shieldCount = Array.isArray(cache.shields) ? cache.shields.length : 0;
  logger.info({ shieldCount }, "Loaded game data from app API");
  await checkContracts();

  const timer = setInterval(refreshGameData, REFRESH_MS);
  timer.unref?.();

  return cache;
}

/**
 * One background refresh. A failed or partial fetch keeps the cached copy:
 * tools go on with data that is a minute old instead of none. Exported for
 * the tests; the interval in loadGameData is what calls it.
 */
export async function refreshGameData(): Promise<void> {
  if (refreshing) return;
  refreshing = true;
  try {
    cache = await fetchGameData();
    loadedAt = Date.now();
    await checkContracts();
    logger.debug("Refreshed game data from app API");
  } catch (err) {
    logger.warn({ err, ageMs: gameDataAgeMs() }, "Game data refresh failed; keeping cached copy");
  } finally {
    refreshing = false;
  }
}

/** Milliseconds since game data was last loaded successfully (for /health). */
export function gameDataAgeMs(): number {
  return loadedAt ? Date.now() - loadedAt : -1;
}

/** A weapon's `ability` from the game data, or undefined for a name the system does not have. */
export function baseWeaponAbility(weapon: string): string | undefined {
  return getGameData().weapons.weapons.find((w) => w.name === weapon)?.ability;
}

/** The game data when it has been loaded, else null (a renderer in a test without it). */
export function gameDataIfLoaded(): GameDataCache | null {
  return cache;
}

export function getGameData(): GameDataCache {
  if (!cache) {
    throw new Error("Game data not loaded. Call loadGameData() first.");
  }
  return cache;
}
