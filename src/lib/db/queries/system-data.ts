import { db } from "@/lib/db/client";
import { systemData, systemDataHistory, systemDataTranslations, users } from "@/lib/db/schema";
import { shownName } from "./shown-name";
import { and, asc, eq, sql } from "drizzle-orm";
import { SYSTEMS, SEED_CREATURES, activeSystem, DEFAULT_SYSTEM } from "@/systems";
import { CREATURES_KIND } from "@/lib/schemas/system-data";
import { isGameTextKind, type GameTexts, type KindTexts } from "@/lib/i18n/game-texts";
import { CodedHttpError } from "@/lib/api/http-error";

/** The system whose rows are read and written. */
export const SYSTEM = process.env.NEXT_PUBLIC_ACTIVE_SYSTEM ?? DEFAULT_SYSTEM;

/**
 * The bundled JSON value for a kind - the seed source and fallback. The
 * creatures kind is not in GameSystem (see SEED_CREATURES), so its seed file
 * is read here.
 */
export async function bundledKind(kind: string): Promise<unknown> {
  if (kind === CREATURES_KIND) {
    const seed = Object.hasOwn(SEED_CREATURES, SYSTEM) ? SEED_CREATURES[SYSTEM] : SEED_CREATURES[activeSystem.id];
    return seed ? seed() : undefined;
  }
  const base = SYSTEMS[SYSTEM] ?? activeSystem;
  return (base as unknown as Record<string, unknown>)[kind];
}

// Every page render and several API routes read the game system. The rows are
// small and change only through /system-admin (setKind below, same process),
// so they are cached briefly and the cache is dropped on every write: admin
// edits still show up on the next request. Their texts in further languages
// (system_data_translations) are read and cached with them; import-translations
// writes those from another process, so they show when the cache runs out.
//
// The cache lives on globalThis: Next bundles this module once for the
// route handlers and once for page rendering, and with module-level variables
// a save in the admin API cleared only the route handlers' copy. Pages kept
// the old system until the TTL ran out (20-60 s in the tests).
const CACHE_TTL_MS = 30_000;

interface StoredGameData {
  rows: Map<string, unknown>;
  texts: GameTexts;
}
interface SystemDataCache {
  cached: (StoredGameData & { at: number }) | null;
  inflight: Promise<StoredGameData> | null;
  generation: number;
}
const globalCache = globalThis as typeof globalThis & { __aedeloreSystemData?: SystemDataCache };
const cache: SystemDataCache = (globalCache.__aedeloreSystemData ??= { cached: null, inflight: null, generation: 0 });

/** The stored texts as a list per kind and language. */
function byKindAndLocale(rows: readonly { kind: string; locale: string; texts: Record<string, string> }[]): GameTexts {
  const out: Record<string, KindTexts> = {};
  for (const r of rows) if (isGameTextKind(r.kind)) out[r.kind] = { ...out[r.kind], [r.locale]: r.texts };
  return out;
}

/** Stored rows for the active system, keyed by kind (cached, see above). */
export async function getStoredKinds(): Promise<Map<string, unknown>> {
  return (await readStored()).rows;
}

/** The active system's texts in further languages, read with the rows (cached, see above). */
export async function getStoredTexts(): Promise<GameTexts> {
  return (await readStored()).texts;
}

async function readStored(): Promise<StoredGameData> {
  if (cache.cached && Date.now() - cache.cached.at < CACHE_TTL_MS) return cache.cached;
  if (!cache.inflight) {
    // A read that started before a save must not cache what it read
    // after the save cleared the cache (the old data stayed for the TTL).
    const startedAt = cache.generation;
    const read: Promise<StoredGameData> = Promise.all([
      db.select({ kind: systemData.kind, data: systemData.data }).from(systemData).where(eq(systemData.system, SYSTEM)),
      db
        .select({ kind: systemDataTranslations.kind, locale: systemDataTranslations.locale, texts: systemDataTranslations.texts })
        .from(systemDataTranslations)
        .where(eq(systemDataTranslations.system, SYSTEM)),
    ])
      .then(([rows, texts]) => {
        const stored = { rows: new Map(rows.map((r) => [r.kind, r.data as unknown])), texts: byKindAndLocale(texts) };
        if (cache.generation === startedAt) cache.cached = { ...stored, at: Date.now() };
        return stored;
      })
      .finally(() => {
        if (cache.inflight === read) cache.inflight = null;
      });
    cache.inflight = read;
  }
  return cache.inflight;
}

export function invalidateSystemDataCache(): void {
  cache.generation += 1;
  cache.cached = null;
  // The next read goes to the database, not to a read started before the save.
  cache.inflight = null;
}

/** Current stored value for a kind (DB row), or the bundled fallback. */
export async function getKind(kind: string): Promise<unknown> {
  const rows = await getStoredKinds();
  return rows.has(kind) ? rows.get(kind) : bundledKind(kind);
}

/**
 * When the stored row of a kind last changed (ISO), or null when the kind has
 * no row and reads the bundled seed. Not cached: it marks the version of the
 * data a copy was made from, and must move at the next save.
 */
export async function getKindUpdatedAt(kind: string): Promise<string | null> {
  const [row] = await db
    .select({ updatedAt: systemData.updatedAt })
    .from(systemData)
    .where(and(eq(systemData.system, SYSTEM), eq(systemData.kind, kind)));
  return row ? row.updatedAt.toISOString() : null;
}

/**
 * A kind as the editor loads it: the stored value, or the bundled seed when
 * there is no row, with the row's updatedAt (ISO; null without a row). Read
 * in one query, not from the cache, so the two always belong together: the
 * editor sends that updatedAt back with its save (setKind).
 */
export async function getKindForEditor(kind: string): Promise<{ data: unknown; updatedAt: string | null }> {
  const [row] = await db
    .select({ data: systemData.data, updatedAt: systemData.updatedAt })
    .from(systemData)
    .where(and(eq(systemData.system, SYSTEM), eq(systemData.kind, kind)));
  return row ? { data: row.data, updatedAt: row.updatedAt.toISOString() } : { data: await bundledKind(kind), updatedAt: null };
}

/**
 * The setting the history trigger on system_data reads the saving user from
 * (system_data_keep_history, see systemDataHistory in schema.ts).
 */
const CHANGED_BY_SETTING = "aedelore.changed_by";

/**
 * Insert or update a kind's data. The whole value is replaced (the editor
 * sends it whole). Live: rendered pages pick it up next request. The value it
 * replaces is kept in system_data_history with `changedBy` (the admin's user
 * id; null when no one is signed in behind the save). The setting is local to
 * the transaction, so it never follows the pooled connection into another
 * query.
 *
 * `expectedUpdatedAt` is the version the editor loaded (getKindForEditor;
 * null for a kind that had no row). The save goes through only while the row
 * is still that version, and is refused with systemDataChanged (409)
 * otherwise, so two saves of one kind at once no longer overwrite each other
 * without a word: the row is locked while it is compared, and of two first
 * saves the one that inserts second is refused. Left out (a page from before
 * the check), the save is one upsert on (system, kind) that replaces whatever
 * is there. Returns the saved row's updatedAt, as getKindForEditor reads it.
 */
export async function setKind(kind: string, data: unknown, changedBy: string | null, expectedUpdatedAt?: string | null): Promise<string> {
  const changed = (): CodedHttpError => new CodedHttpError(409, "systemDataChanged");
  const where = and(eq(systemData.system, SYSTEM), eq(systemData.kind, kind));
  const savedAt = await db.transaction(async (tx): Promise<Date> => {
    if (changedBy) await tx.execute(sql`SELECT set_config(${CHANGED_BY_SETTING}, ${changedBy}, true)`);
    if (expectedUpdatedAt === undefined) {
      const at = new Date();
      await tx
        .insert(systemData)
        .values({ system: SYSTEM, kind, data, updatedAt: at })
        .onConflictDoUpdate({ target: [systemData.system, systemData.kind], set: { data: sql`excluded.data`, updatedAt: at } });
      return at;
    }
    const [row] = await tx.select({ updatedAt: systemData.updatedAt }).from(systemData).where(where).for("update");
    const at = new Date();
    if (!row) {
      if (expectedUpdatedAt !== null) throw changed();
      const made = await tx
        .insert(systemData)
        .values({ system: SYSTEM, kind, data, updatedAt: at })
        .onConflictDoNothing({ target: [systemData.system, systemData.kind] })
        .returning({ id: systemData.id });
      if (made.length === 0) throw changed();
      return at;
    }
    // Compared as the editor got it: in milliseconds (a row written by a
    // migration has microseconds, which the read drops).
    if (expectedUpdatedAt === null || row.updatedAt.getTime() !== Date.parse(expectedUpdatedAt)) throw changed();
    await tx.update(systemData).set({ data, updatedAt: at }).where(where);
    return at;
  });
  invalidateSystemDataCache();
  return savedAt.toISOString();
}

/** One earlier value of a kind, without the value itself. */
export interface KindVersion {
  /** The system_data_history row, which a restore names. */
  id: number;
  /** When this value was saved (ISO). */
  savedAt: string;
  /** The display name of the admin who saved it, or null when that is not known. */
  savedBy: string | null;
  /** The size of the value as stored JSON text, in bytes. */
  bytes: number;
}

/** A kind's history as /system-admin lists it. */
export interface KindHistory {
  /** The live value: when and by whom it was saved. Null while the kind has no row and reads the seed. */
  current: { savedAt: string; savedBy: string | null } | null;
  /** The earlier values, newest first: at most the 50 the trigger keeps. */
  versions: KindVersion[];
}

/** The admin's display name; an admin without one is unnamed, as the sign-in name stays with the account. */
const displayName = shownName(sql`${users.displayName}`);

/**
 * The earlier values of a kind, newest first, and who saved each. A history
 * row's changed_by is the admin whose save replaced that value, so the one
 * who saved a value is the changed_by of the row before it, and the live
 * value's is that of the newest row. The oldest kept value, a value from a
 * migration or seed, and an account that is anonymized or gone have no name.
 */
export async function listKindHistory(kind: string): Promise<KindHistory> {
  const [rows, [live]] = await Promise.all([
    db
      .select({
        id: systemDataHistory.id,
        savedAt: systemDataHistory.updatedAt,
        replacedBy: displayName,
        bytes: sql<number>`octet_length(${systemDataHistory.data}::text)`.mapWith(Number),
      })
      .from(systemDataHistory)
      .leftJoin(users, eq(users.id, systemDataHistory.changedBy))
      .where(and(eq(systemDataHistory.system, SYSTEM), eq(systemDataHistory.kind, kind)))
      .orderBy(asc(systemDataHistory.id)),
    db.select({ updatedAt: systemData.updatedAt }).from(systemData).where(and(eq(systemData.system, SYSTEM), eq(systemData.kind, kind))),
  ]);
  const versions = rows.map((row, i): KindVersion => ({
    id: row.id,
    savedAt: row.savedAt.toISOString(),
    savedBy: i > 0 ? rows[i - 1].replacedBy : null,
    bytes: row.bytes,
  }));
  return {
    current: live ? { savedAt: live.updatedAt.toISOString(), savedBy: rows.at(-1)?.replacedBy ?? null } : null,
    versions: versions.reverse(),
  };
}

/** One earlier version of a kind with its value, or null when this kind has no version with that id. */
export async function getKindVersion(kind: string, versionId: number): Promise<{ data: unknown } | null> {
  const [row] = await db
    .select({ data: systemDataHistory.data })
    .from(systemDataHistory)
    .where(and(eq(systemDataHistory.id, versionId), eq(systemDataHistory.system, SYSTEM), eq(systemDataHistory.kind, kind)));
  return row ?? null;
}
