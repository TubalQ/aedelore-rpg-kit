import { eq, and, inArray, isNotNull, isNull, lt, ne, sql } from "drizzle-orm";
import { db } from "@/lib/db/client";
import { gameSessions, campaigns } from "@/lib/db/schema";
import { SessionDataSchema, SessionEncounterSummarySchema } from "@/lib/schemas/session";
import { tolerantArray } from "@/lib/schemas/tolerant";
import { getStashMap, getStashMaps, getStashPlaceEntries, hydrateSessionData, linkSessionPatch, lockStashForSave } from "@/lib/db/queries/stash";
import { getCampaignHoldings, getCampaignRoster, getCampaignRosters } from "@/lib/db/queries/session-characters";
import { mergeSessionAgainstBase } from "@/lib/session/merge";
import { accountDataBytes, assertWithinBudget, campaignOwner } from "@/lib/api/data-budget";
import { EMPTY_ROSTER, linkSessionCharacters, withCurrentNames } from "@/lib/session/character-refs";
import { linkPlaceRefs, withCurrentPlaceNames } from "@/lib/session/place-refs";
import { keepRecordedHolders, withCurrentHolders } from "@/lib/session/holders";
import type { SessionData, SessionRow, SessionSummary } from "@/lib/schemas/session";

/** How stale campaigns.updatedAt may get before a session save bumps it. */
export const CAMPAIGN_TOUCH_INTERVAL_MS = 5 * 60 * 1000;

function isUniqueViolation(err: unknown): boolean {
  for (let e: unknown = err, depth = 0; e && depth < 3; depth++) {
    if ((e as { code?: unknown }).code === "23505") return true;
    e = (e as { cause?: unknown }).cause;
  }
  return false;
}

function toSessionRow(r: typeof gameSessions.$inferSelect): SessionRow {
  // Every field of SessionDataSchema is tolerant, so this only fails when the
  // stored value is not an object at all. Even then one session must not take
  // the campaign's whole session list down: log it and read it as empty.
  const parsed = SessionDataSchema.safeParse(r.data);
  if (!parsed.success) {
    console.error(`[sessions] session ${r.id} has unreadable data, served as empty`, parsed.error);
  }
  return {
    ...r,
    title: r.title ?? "",
    data: parsed.success ? parsed.data : SessionDataSchema.parse({}),
  };
}

/**
 * Session rows with stash content overlaid on their items/equipment, the
 * current names of the characters things are shared with, and the
 * holders of the items and equipment as the characters hold them. One
 * stash read and two character reads per campaign.
 */
async function toHydratedRows(rows: (typeof gameSessions.$inferSelect)[]): Promise<SessionRow[]> {
  const campaignIds = rows.map((r) => r.campaignId);
  const [maps, rosters, holdings] = await Promise.all([getStashMaps(campaignIds), getCampaignRosters(campaignIds), getCampaignHoldings(campaignIds)]);
  return rows.map((r) => {
    const row = toSessionRow(r);
    const stash = maps.get(r.campaignId);
    const named = withCurrentNames(stash ? hydrateSessionData(row.data, stash) : row.data, rosters.get(r.campaignId) ?? EMPTY_ROSTER);
    return { ...row, data: withCurrentHolders(named, holdings.get(r.campaignId) ?? []) };
  });
}

/** Only these sessions when `ids` is given (none when it is empty), else all of them. */
function onlySessions(ids: readonly number[] | undefined) {
  return ids ? inArray(gameSessions.id, [...ids]) : undefined;
}

/** The campaign's sessions, whole and hydrated; with `ids`, only those of them. Only the campaign's DM gets them. */
export async function getSessionsByCampaign(
  campaignId: number,
  userId: string,
  ids?: readonly number[],
): Promise<SessionRow[]> {
  const campaign = await db
    .select({ id: campaigns.id })
    .from(campaigns)
    .where(
      and(
        eq(campaigns.id, campaignId),
        eq(campaigns.userId, userId),
        isNull(campaigns.deletedAt),
      ),
    );

  if (campaign.length === 0) return [];

  const rows = await db
    .select()
    .from(gameSessions)
    .where(
      and(
        eq(gameSessions.campaignId, campaignId),
        isNull(gameSessions.deletedAt),
        onlySessions(ids),
      ),
    )
    .orderBy(gameSessions.sessionNumber);

  return toHydratedRows(rows);
}

// A session summary's scenes, as the session's data reads them
// (SessionDataSchema: a list that is not an array is empty, an element that is
// not an object is left out) with only the fields a summary shows. The rest of
// the data stays in the database.
const encounterSummaries = sql<unknown>`coalesce((
  SELECT jsonb_agg(jsonb_build_object('name', e->'name', 'location', e->'location', 'locationRef', e->'locationRef', 'day', e->'day', 'time', e->'time') ORDER BY i)
  FROM jsonb_array_elements(CASE WHEN jsonb_typeof(${gameSessions.data}->'encounters') = 'array' THEN ${gameSessions.data}->'encounters' ELSE '[]'::jsonb END) WITH ORDINALITY AS t(e, i)
  WHERE jsonb_typeof(e) = 'object'
), '[]'::jsonb)`;
const EncounterSummariesSchema = tolerantArray(SessionEncounterSummarySchema);

/**
 * The campaign's sessions as its lists show them (the DM's session list, the
 * stash's session picker): the same sessions, in the same order, with the
 * same scenes as getSessionsByCampaign gives, without reading their data into
 * the app. Only the campaign's DM gets them.
 */
export async function getSessionSummariesByCampaign(
  campaignId: number,
  userId: string,
  ids?: readonly number[],
): Promise<SessionSummary[]> {
  const campaign = await db
    .select({ id: campaigns.id })
    .from(campaigns)
    .where(and(eq(campaigns.id, campaignId), eq(campaigns.userId, userId), isNull(campaigns.deletedAt)));
  if (campaign.length === 0) return [];

  const [rows, places] = await Promise.all([
    db
      .select({
        id: gameSessions.id,
        campaignId: gameSessions.campaignId,
        sessionNumber: gameSessions.sessionNumber,
        title: gameSessions.title,
        date: gameSessions.date,
        status: gameSessions.status,
        started: gameSessions.started,
        createdAt: gameSessions.createdAt,
        updatedAt: gameSessions.updatedAt,
        encounters: encounterSummaries,
      })
      .from(gameSessions)
      .where(and(eq(gameSessions.campaignId, campaignId), isNull(gameSessions.deletedAt), onlySessions(ids)))
      .orderBy(gameSessions.sessionNumber),
    getStashPlaceEntries(campaignId),
  ]);
  // A scene at a stash place shows the place's current name, as hydration gives it.
  const placeNames = new Map(places.map((p) => [p.id, p.name]));
  return rows.map((r) => ({
    ...r,
    title: r.title ?? "",
    encounters: withCurrentPlaceNames({ encounters: EncounterSummariesSchema.parse(r.encounters) }, placeNames).encounters,
  }));
}

export async function getSessionById(
  id: number,
  userId: string,
): Promise<SessionRow | null> {
  const rows = await db
    .select()
    .from(gameSessions)
    .where(
      and(
        eq(gameSessions.id, id),
        eq(gameSessions.userId, userId),
        isNull(gameSessions.deletedAt),
      ),
    );

  return rows[0] ? (await toHydratedRows([rows[0]]))[0] : null;
}

/**
 * A new session in the user's campaign. `started`: a session the DM creates
 * in the web is planned until they start it (false); one made through the
 * MCP is started at once, as every session was before planning existed.
 */
export async function createSession(
  userId: string,
  campaignId: number,
  input: { title?: string; date?: string; location?: string; gameLocation?: string },
  options: { started: boolean },
): Promise<SessionRow | null> {
  const defaultData: SessionData = SessionDataSchema.parse({});

  // The number is computed inside the INSERT, and the partial unique index
  // (campaign_id, session_number) WHERE deleted_at IS NULL turns a concurrent
  // double-create into a unique violation, which is retried with the next number.
  // Each attempt is its own transaction, which the data budget can roll back
  // (data-budget.ts). The ownership check sits in the same transaction with the
  // campaign row share-locked: a hand-over (campaign-transfer.ts) locks it for
  // update, so a create waits for it and then finds the campaign gone from this
  // user, and a hand-over that comes second moves the new session along.
  let rows: Array<typeof gameSessions.$inferSelect> = [];
  let owned = true;
  for (let attempt = 0; attempt < 3 && owned && rows.length === 0; attempt++) {
    try {
      rows = await db.transaction(async (tx) => {
        const own = await tx
          .select({ id: campaigns.id, catalogStatus: campaigns.catalogStatus })
          .from(campaigns)
          .where(
            and(
              eq(campaigns.id, campaignId),
              eq(campaigns.userId, userId),
              isNull(campaigns.deletedAt),
            ),
          )
          .for("share");
        if (own.length === 0) {
          owned = false;
          return [];
        }
        const inserted = await tx
          .insert(gameSessions)
          .values({
            campaignId,
            userId,
            sessionNumber: sql`(SELECT coalesce(max(${gameSessions.sessionNumber}), 0) + 1 FROM ${gameSessions} WHERE ${gameSessions.campaignId} = ${campaignId} AND ${gameSessions.deletedAt} IS NULL)`,
            title: input.title || "",
            date: input.date || null,
            location: input.location || null,
            gameLocation: input.gameLocation || null,
            // A ready campaign is never played: its sessions stay planned.
            started: own[0].catalogStatus ? false : options.started,
            data: defaultData as Record<string, unknown>,
          })
          .returning();
        await assertWithinBudget(tx, userId);
        return inserted;
      });
    } catch (err) {
      if (attempt === 2 || !isUniqueViolation(err)) throw err;
    }
  }
  if (!owned) return null;

  await db
    .update(campaigns)
    .set({ updatedAt: new Date() })
    .where(eq(campaigns.id, campaignId));

  return rows[0] ? toSessionRow(rows[0]) : null;
}

export interface SavedSession {
  session: SessionRow;
  /** Data keys not written: changed elsewhere in a way the save could not be combined with. */
  conflicts: string[];
  /** Data keys written with someone else's change combined in. */
  merged: string[];
}

export async function updateSession(
  id: number,
  userId: string,
  updates: {
    title?: string;
    date?: string;
    location?: string;
    gameLocation?: string;
    /** Already validated with sanitizeDataPatch (see the PUT route). */
    data?: Record<string, unknown>;
    /**
     * What each changed data key was when the caller started changing it. With
     * a base, the save is merged against the stored value (mergeSessionAgainstBase).
     */
    base?: Record<string, unknown>;
    /** Data keys an earlier, failed save tried to write (see mergeSessionAgainstBase). */
    tried?: Record<string, unknown>;
  },
): Promise<SavedSession | null> {
  const setClause: Record<string, unknown> = { updatedAt: new Date() };

  if (updates.title !== undefined) setClause.title = updates.title;
  if (updates.date !== undefined) setClause.date = updates.date;
  if (updates.location !== undefined) setClause.location = updates.location;
  if (updates.gameLocation !== undefined) setClause.gameLocation = updates.gameLocation;

  // The session row is read with FOR UPDATE inside the transaction, so a
  // lock cannot land between the check and the write. Before, the stash
  // write-through below committed even when the UPDATE then matched nothing
  // because the session had just been locked.
  let conflicts: string[] = [];
  let merged: string[] = [];
  const rows = await db.transaction(async (tx) => {
    // NPC and place entries first, then sessions: the lock order of every such path.
    await lockStashForSave(tx, id, userId, updates.data);
    const existing = await tx
      .select()
      .from(gameSessions)
      .where(
        and(
          eq(gameSessions.id, id),
          eq(gameSessions.userId, userId),
          isNull(gameSessions.deletedAt),
        ),
      )
      .for("update");
    if (!existing[0] || existing[0].status === "locked") return [];
    const campaignId = existing[0].campaignId;
    // The data budget (data-budget.ts) counts the save with the stash entries
    // it creates or writes, so the account's size is read before any of them.
    const budgetOwner = updates.data && Object.keys(updates.data).length > 0 ? await campaignOwner(tx, campaignId) : null;
    const before = budgetOwner ? await accountDataBytes(tx, budgetOwner) : 0;

    let patch = updates.data;
    const roster = patch ? await getCampaignRoster(campaignId, tx) : EMPTY_ROSTER;
    if (patch && updates.base && Object.keys(patch).length > 0) {
      // The row is locked, so nothing changes between the comparison and the
      // write. Compared with the data as the caller sees it (parsed, with stash
      // content, current character and place names, and the holders the
      // characters have), since that is what the base was taken from.
      const holdings = (await getCampaignHoldings([campaignId], tx)).get(campaignId) ?? [];
      const view = withCurrentHolders(withCurrentNames(hydrateSessionData(toSessionRow(existing[0]).data, await getStashMap(campaignId, tx)), roster), holdings);
      const result = mergeSessionAgainstBase(view as Record<string, unknown>, patch, updates.base, updates.tried);
      patch = keepRecordedHolders(result.patch, updates.data ?? {}, updates.base, withCurrentNames(toSessionRow(existing[0]).data, roster));
      conflicts = result.conflicts;
      merged = result.merged;
    }

    if (patch && Object.keys(patch).length > 0) {
      // NPCs, items and equipment are stash placements: link them (by id, or
      // a new stash entry) before storing, in the same transaction. A renamed
      // NPC moves its links in every session placing it.
      // Names in visibleTo/givenTo get the id of the character they stand for.
      // Place links get the id of the place they name, after the visits are
      // linked: a visit new in this save has its place by then.
      const stashed = await linkSessionPatch(tx, campaignId, patch, existing[0].data, id);
      const stored = toSessionRow(existing[0]).data;
      const scenes = (Array.isArray(stashed.encounters) ? SessionDataSchema.shape.encounters.parse(stashed.encounters) : stored.encounters).map((e) => e.name);
      const visits = Array.isArray(stashed.places) ? stashed.places : stored.places;
      const placed = linkPlaceRefs(stashed, await getStashPlaceEntries(campaignId, tx), scenes, visits);
      const linked = linkSessionCharacters(placed, roster);
      setClause.data = sql`${gameSessions.data} || ${JSON.stringify(linked)}::jsonb`;
    }
    // The row is held FOR UPDATE; the conditions below are a second guard.
    const updated = await tx
      .update(gameSessions)
      .set(setClause)
      .where(
        and(
          eq(gameSessions.id, id),
          eq(gameSessions.userId, userId),
          isNull(gameSessions.deletedAt),
          ne(gameSessions.status, "locked"),
        ),
      )
      .returning();
    if (updated[0]) {
      if (budgetOwner && setClause.data !== undefined) await assertWithinBudget(tx, budgetOwner, before);
      // The campaign's updatedAt orders the campaign list; it is bumped at
      // most every few minutes. Each write to campaigns notifies every open
      // tab of the campaign, which then reloads its campaign, shop, list and
      // chat, so once per save (every few seconds while editing) is too often.
      const now = new Date();
      await tx
        .update(campaigns)
        .set({ updatedAt: now })
        .where(and(eq(campaigns.id, campaignId), lt(campaigns.updatedAt, new Date(now.getTime() - CAMPAIGN_TOUCH_INTERVAL_MS))));
    }
    return updated;
  });

  return rows[0] ? { session: (await toHydratedRows([rows[0]]))[0], conflicts, merged } : null;
}

/**
 * Whether the user's live session is in a ready campaign, which is
 * never played: it is not started or locked.
 */
async function inCatalogCampaign(id: number, userId: string): Promise<boolean> {
  const rows = await db
    .select({ id: gameSessions.id })
    .from(gameSessions)
    .innerJoin(campaigns, eq(campaigns.id, gameSessions.campaignId))
    .where(and(eq(gameSessions.id, id), eq(gameSessions.userId, userId), isNull(gameSessions.deletedAt), isNotNull(campaigns.catalogStatus)));
  return rows.length > 0;
}

/** Locks the user's session: true, or false when there is none, or "catalog" in a ready campaign. */
export async function lockSession(id: number, userId: string): Promise<boolean | "catalog"> {
  if (await inCatalogCampaign(id, userId)) return "catalog";
  // A locked session has been played: it is started when it is unlocked again.
  const rows = await db
    .update(gameSessions)
    .set({ status: "locked", started: true, updatedAt: new Date() })
    .where(
      and(
        eq(gameSessions.id, id),
        eq(gameSessions.userId, userId),
        isNull(gameSessions.deletedAt),
      ),
    )
    .returning();
  return rows.length > 0;
}

/**
 * Starts the user's session: the players see it from now on (sessionState).
 * Starting a started or locked session changes nothing and is not an error.
 * "catalog": the session is in a ready campaign, which is never played.
 */
export async function startSession(id: number, userId: string): Promise<boolean | "catalog"> {
  if (await inCatalogCampaign(id, userId)) return "catalog";
  const mine = and(eq(gameSessions.id, id), eq(gameSessions.userId, userId), isNull(gameSessions.deletedAt));
  // Only a planned session is written, so that a start that changes nothing
  // does not reload the players' views.
  const rows = await db
    .update(gameSessions)
    .set({ started: true, updatedAt: new Date() })
    .where(and(mine, eq(gameSessions.started, false)))
    .returning({ id: gameSessions.id });
  if (rows.length > 0) return true;
  const existing = await db.select({ id: gameSessions.id }).from(gameSessions).where(mine);
  return existing.length > 0;
}

export async function unlockSession(id: number, userId: string): Promise<boolean> {
  const rows = await db
    .update(gameSessions)
    .set({ status: "active", updatedAt: new Date() })
    .where(
      and(
        eq(gameSessions.id, id),
        eq(gameSessions.userId, userId),
        isNull(gameSessions.deletedAt),
      ),
    )
    .returning();
  return rows.length > 0;
}

export async function softDeleteSession(id: number, userId: string): Promise<boolean | "locked"> {
  const existing = await db
    .select({ campaignId: gameSessions.campaignId, status: gameSessions.status })
    .from(gameSessions)
    .where(
      and(
        eq(gameSessions.id, id),
        eq(gameSessions.userId, userId),
        isNull(gameSessions.deletedAt),
      ),
    );

  if (existing.length === 0) return false;
  // A locked (finished) session is not deleted: the list hides Delete for
  // it, but the API took the call. Unlock it first.
  if (existing[0].status === "locked") return "locked";

  const now = new Date();
  await db.transaction(async (tx) => {
    await tx.update(gameSessions).set({ deletedAt: now, updatedAt: now }).where(eq(gameSessions.id, id));
    await tx.update(campaigns).set({ updatedAt: now }).where(eq(campaigns.id, existing[0].campaignId));
  });

  return true;
}

/**
 * The user's sessions in the trash: only those deleted on their own. A
 * session that went with its campaign comes back with the campaign; listing
 * it gave a Restore that always failed.
 */
export async function getDeletedSessions(userId: string) {
  return db
    .select()
    .from(gameSessions)
    .innerJoin(campaigns, eq(campaigns.id, gameSessions.campaignId))
    .where(and(eq(gameSessions.userId, userId), sql`${gameSessions.deletedAt} IS NOT NULL`, isNull(campaigns.deletedAt)))
    .then((rows) => rows.map((r) => ({ ...r.game_sessions, campaignName: r.campaigns.name })));
}

/** The campaign of the user's session in the trash (its limit is counted per campaign), or null. */
export async function trashedSessionCampaign(id: number, userId: string): Promise<number | null> {
  const [row] = await db
    .select({ campaignId: gameSessions.campaignId })
    .from(gameSessions)
    .where(and(eq(gameSessions.id, id), eq(gameSessions.userId, userId), sql`${gameSessions.deletedAt} IS NOT NULL`));
  return row?.campaignId ?? null;
}

export async function restoreSession(id: number, userId: string) {
  const [existing] = await db
    .select({ campaignId: gameSessions.campaignId })
    .from(gameSessions)
    .where(
      and(
        eq(gameSessions.id, id),
        eq(gameSessions.userId, userId),
        sql`${gameSessions.deletedAt} IS NOT NULL`,
      ),
    );
  if (!existing) return null;

  // Don't restore a session whose campaign is still deleted - it would be live
  // but unreachable (session queries join on a non-deleted campaign), and the
  // campaign's cascade-restore wouldn't re-cover it. Restore the campaign first.
  const [campaign] = await db
    .select({ deletedAt: campaigns.deletedAt })
    .from(campaigns)
    .where(eq(campaigns.id, existing.campaignId));
  if (campaign?.deletedAt) return null;

  // A new session may have taken this number while it sat in the trash; then
  // it comes back as the next free number instead of colliding.
  const live = sql`(SELECT 1 FROM ${gameSessions} g WHERE g.campaign_id = ${existing.campaignId} AND g.session_number = ${gameSessions.sessionNumber} AND g.deleted_at IS NULL AND g.id <> ${gameSessions.id})`;
  const nextFree = sql`(SELECT coalesce(max(g.session_number), 0) + 1 FROM ${gameSessions} g WHERE g.campaign_id = ${existing.campaignId} AND g.deleted_at IS NULL)`;
  const rows = await db
    .update(gameSessions)
    .set({
      deletedAt: null,
      updatedAt: new Date(),
      sessionNumber: sql`CASE WHEN EXISTS ${live} THEN ${nextFree} ELSE ${gameSessions.sessionNumber} END`,
    })
    .where(
      and(
        eq(gameSessions.id, id),
        eq(gameSessions.userId, userId),
        sql`${gameSessions.deletedAt} IS NOT NULL`,
      ),
    )
    .returning();
  return rows[0] ?? null;
}

export async function permanentDeleteSession(id: number, userId: string) {
  const rows = await db
    .delete(gameSessions)
    .where(
      and(
        eq(gameSessions.id, id),
        eq(gameSessions.userId, userId),
        sql`${gameSessions.deletedAt} IS NOT NULL`,
      ),
    )
    .returning();
  return rows[0] ?? null;
}
