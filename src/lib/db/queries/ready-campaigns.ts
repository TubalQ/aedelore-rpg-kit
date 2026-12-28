import { and, asc, eq, isNotNull, isNull, sql } from "drizzle-orm";
import { db } from "@/lib/db/client";
import { campaignItems, campaigns, gameSessions } from "@/lib/db/schema";
import { CATALOG_DRAFT, moveCampaignToCatalog, type CatalogMove, type CatalogMoveRefusal } from "@/lib/db/shared-ops.mjs";
import { getStashMap, hydrateSessionData } from "@/lib/db/queries/stash";
import { getSettingsStrict } from "@/lib/db/queries/app-settings";
import { assertFieldSizes, assertUnderCount } from "@/lib/api/limits";
import { assertWithinBudget } from "@/lib/api/data-budget";
import { CodedHttpError } from "@/lib/api/http-error";
import { clearCharacterRefs, remapSessionData, toPlannedSession } from "@/lib/campaign/ready-import";
import { catalogSessions, type CatalogFile } from "@/lib/campaign/catalog-file";
import { SessionDataSchema } from "@/lib/schemas/session";
import { STASH_KINDS, isStashKind, stashKindsCountedWith, type StashKind } from "@/lib/schemas/stash";
import type { Locale } from "@/lib/schemas/preferences";
import type {
  CatalogCampaignAdminRow,
  CatalogStatus,
  ReadyCampaignImport,
  ReadyCampaignStashEntry,
  ReadyCampaignSummary,
  ReadyCampaignView,
  UpdateCatalogCampaignInput,
} from "@/lib/schemas/ready-campaign";

// Ready campaigns. An admin's campaign with a catalog status is in the
// catalog (Publicerade kampanjer): the admin edits it with the ordinary DM
// views and routes, which are owner-scoped. The published ones are read and
// imported by every signed-in user (Färdiga kampanjer). An import is a new
// ordinary campaign of the user's, a copy: later changes to the ready
// campaign only reach later imports.

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

const PUBLISHED: CatalogStatus = "published";

/**
 * The live sessions of the campaign row, as the catalog counts them. The
 * column is written out with its table: drizzle writes ${campaigns.id} as a
 * bare "id" in a select, which inside the subquery is the session's own id.
 */
const SESSION_COUNT = sql<number>`(SELECT count(*)::int FROM game_sessions gs WHERE gs.campaign_id = "campaigns"."id" AND gs.deleted_at IS NULL)`;

const SUMMARY_COLUMNS = {
  id: campaigns.id,
  name: campaigns.name,
  description: campaigns.description,
  lang: campaigns.catalogLang,
  sessionCount: SESSION_COUNT,
};

type SummaryRow = { id: number; name: string; description: string | null; lang: Locale | null; sessionCount: number };

function toSummary(r: SummaryRow): ReadyCampaignSummary {
  // A catalog campaign always has a language (campaigns_catalog_lang_set).
  return { id: r.id, name: r.name, description: r.description ?? "", lang: r.lang ?? "sv", sessionCount: Number(r.sessionCount) };
}

/**
 * The owner is still an admin: only an admin manages the catalog, so the
 * campaigns of an owner who is no longer one are not offered to anybody.
 */
const OWNER_IS_ADMIN = sql`EXISTS (SELECT 1 FROM users u WHERE u.id = "campaigns"."user_id" AND u.is_admin)`;

/** A published ready campaign that is not in the trash and whose owner is an admin. */
const publishedLive = (id?: number) =>
  and(id === undefined ? undefined : eq(campaigns.id, id), eq(campaigns.catalogStatus, PUBLISHED), isNull(campaigns.deletedAt), OWNER_IS_ADMIN);

/** The published ready campaigns, by name: Färdiga kampanjer and the wiki's list. */
export async function listPublishedCatalog(): Promise<ReadyCampaignSummary[]> {
  const rows = await db.select(SUMMARY_COLUMNS).from(campaigns).where(publishedLive()).orderBy(asc(campaigns.name), asc(campaigns.id));
  return rows.map(toSummary);
}

/**
 * A published ready campaign to read before an import: its live sessions'
 * planning (toPlannedSession) with the stash content in it and nobody's
 * character, and its
 * stash. Null for anything else (a draft, the trash, an ordinary campaign).
 */
export async function getReadyCampaignView(id: number): Promise<ReadyCampaignView | null> {
  const [row] = await db.select(SUMMARY_COLUMNS).from(campaigns).where(publishedLive(id));
  if (!row) return null;
  const [sessionRows, stashRows, stashMap] = await Promise.all([
    db
      .select({ sessionNumber: gameSessions.sessionNumber, title: gameSessions.title, location: gameSessions.location, gameLocation: gameSessions.gameLocation, data: gameSessions.data })
      .from(gameSessions)
      .where(and(eq(gameSessions.campaignId, id), isNull(gameSessions.deletedAt)))
      .orderBy(asc(gameSessions.sessionNumber)),
    db
      .select({ id: campaignItems.id, kind: campaignItems.kind, data: campaignItems.data })
      .from(campaignItems)
      .where(eq(campaignItems.campaignId, id))
      .orderBy(asc(campaignItems.sortOrder), asc(campaignItems.id)),
    getStashMap(id),
  ]);
  const sessions = sessionRows.map((s) => {
    const parsed = SessionDataSchema.safeParse(toPlannedSession(clearCharacterRefs(s.data ?? {})));
    const data = parsed.success ? parsed.data : SessionDataSchema.parse({});
    return { sessionNumber: s.sessionNumber, title: s.title ?? "", location: s.location, gameLocation: s.gameLocation, data: hydrateSessionData(data, stashMap) };
  });
  const stash: ReadyCampaignStashEntry[] = stashRows.filter((r) => isStashKind(r.kind)).map((r) => ({ id: r.id, kind: r.kind, data: r.data }));
  return { campaign: toSummary(row), sessions, stash };
}

type StashSource = { id: number; kind: StashKind };
type SessionSource = { title: string | null; location: string | null; game_location: string | null; data: Record<string, unknown> | null };

/** 409 when the copy would hold more sessions or stash entries than a campaign may. */
async function assertCopyFits(tx: Tx, sessions: number, stash: readonly StashSource[]): Promise<void> {
  const { limits } = await getSettingsStrict(tx);
  if (sessions > limits.sessionsPerCampaign) throw new CodedHttpError(409, "tooManySessions", { max: limits.sessionsPerCampaign });
  for (const kind of STASH_KINDS) {
    const group = stashKindsCountedWith(kind);
    if (stash.filter((e) => group.includes(e.kind)).length > limits.stashPerCampaign) {
      throw new CodedHttpError(409, "tooManyStashEntries", { max: limits.stashPerCampaign });
    }
  }
}

/** `count` new stash entry ids, taken before the entries are written so sessions can point at them. */
async function newStashIds(tx: Tx, count: number): Promise<number[]> {
  return Array.from(await tx.execute<{ id: number }>(sql`
    SELECT nextval(pg_get_serial_sequence('campaign_items', 'id'))::int AS id FROM generate_series(1, ${count})
  `)).map((r) => Number(r.id));
}

/**
 * The user imports a published ready campaign: a new ordinary campaign of
 * theirs, as its DM, with the ready campaign's name and description, its
 * live sessions as planned sessions numbered from 1 with only their planning
 * (toPlannedSession), and its stash, every link in the sessions pointing at
 * the copies. Nothing else comes along (no
 * share code, shop, chat, logs, players or characters). One transaction: the
 * campaign limit or the data budget refuses the whole import.
 */
export async function importReadyCampaign(readyId: number, userId: string): Promise<ReadyCampaignImport> {
  return db.transaction(async (tx) => {
    const [source] = Array.from(await tx.execute<{ id: number; name: string; description: string | null }>(sql`
      SELECT id, name, description FROM campaigns
      WHERE id = ${readyId} AND catalog_status = ${PUBLISHED} AND deleted_at IS NULL AND ${OWNER_IS_ADMIN}
      FOR SHARE OF campaigns
    `));
    if (!source) throw new CodedHttpError(404, "readyCampaignNotFound");
    // One import of this user's at a time, so two at once cannot both pass the count.
    await tx.execute(sql`SELECT id FROM users WHERE id = ${userId} FOR UPDATE`);
    await assertUnderCount("campaigns", userId, tx);

    const stash = Array.from(await tx.execute<StashSource>(sql`
      SELECT id, kind FROM campaign_items WHERE campaign_id = ${readyId} ORDER BY id
    `)).filter((e) => isStashKind(e.kind));
    const sessions = Array.from(await tx.execute<SessionSource>(sql`
      SELECT title, location, game_location, data FROM game_sessions
      WHERE campaign_id = ${readyId} AND deleted_at IS NULL ORDER BY session_number
    `));
    await assertCopyFits(tx, sessions.length, stash);

    const [created] = await tx.insert(campaigns).values({ userId, name: source.name, description: source.description }).returning({ id: campaigns.id });
    const campaignId = created.id;

    const idMap = new Map<number, number>();
    if (stash.length > 0) {
      // The copies' ids first, so the sessions can point at them.
      const ids = await newStashIds(tx, stash.length);
      stash.forEach((entry, i) => idMap.set(entry.id, ids[i]));
      // Copied in SQL, timestamps as they are: updated_at as the source's, so a
      // copied enemy template is no newer than the enemies copied from it.
      const list = (values: number[]) => sql.join(values.map((v) => sql`${v}`), sql`, `);
      await tx.execute(sql`
        INSERT INTO campaign_items (id, campaign_id, kind, data, sort_order, created_at, updated_at)
        SELECT m.new_id, ${campaignId}, ci.kind, ci.data, ci.sort_order, ci.created_at, ci.updated_at
        FROM campaign_items ci
        JOIN unnest(ARRAY[${list(stash.map((e) => e.id))}]::int[], ARRAY[${list(ids)}]::int[]) AS m(old_id, new_id) ON m.old_id = ci.id
        WHERE ci.campaign_id = ${readyId}
      `);
    }

    if (sessions.length > 0) {
      await tx.insert(gameSessions).values(
        sessions.map((s, i) => ({
          campaignId,
          userId,
          sessionNumber: i + 1,
          title: s.title ?? "",
          location: s.location,
          gameLocation: s.game_location,
          status: "active" as const,
          started: false,
          date: null,
          data: toPlannedSession(clearCharacterRefs(remapSessionData(s.data ?? {}, idMap))),
        })),
      );
    }

    await assertWithinBudget(tx, userId);
    return { campaignId };
  });
}

/** What importCatalogFile made: the draft's id, what it holds, and the stash ids the file referred to without an entry. */
export type CatalogFileImport = { campaignId: number; sessions: number; stash: Record<StashKind, number>; dropped: number[] };

/** Why importCatalogFile made nothing: no live account has the id, or it is no admin. */
export type CatalogFileRefusal = "missing" | "notAdmin";

/**
 * A campaign file (catalog-file.ts, checked) becomes a draft ready campaign
 * of the admin `ownerId`, in the caller's transaction: the operator command
 * catalog-import. The same copy as importReadyCampaign makes, into the
 * catalog instead of a user's campaigns: the file's stash with new ids, its
 * live sessions as planned sessions numbered from 1 pointing at them
 * (catalogSessions), the name and description, and nothing else (no share
 * code, shop or players). The catalog campaign is not counted against the
 * campaign limit; the session and stash limits, the field size and the
 * owner's data budget are checked as for an import, and refuse with the
 * same errors (CodedHttpError), which roll the transaction back.
 */
export async function importCatalogFile(tx: Tx, file: CatalogFile, ownerId: string, lang: Locale): Promise<CatalogFileImport | { refused: CatalogFileRefusal }> {
  const [owner] = Array.from(await tx.execute<{ is_admin: boolean }>(sql`
    SELECT is_admin FROM users WHERE id = ${ownerId} AND deleted_at IS NULL FOR UPDATE
  `));
  if (!owner) return { refused: "missing" };
  if (!owner.is_admin) return { refused: "notAdmin" };

  await assertCopyFits(tx, file.sessions.length, file.stash.map((e) => ({ id: e.oldId, kind: e.content.kind })));
  for (const entry of file.stash) await assertFieldSizes(entry.content.data, tx);

  const [created] = await tx
    .insert(campaigns)
    .values({ userId: ownerId, name: file.campaign.name, description: file.campaign.description, catalogStatus: CATALOG_DRAFT, catalogLang: lang })
    .returning({ id: campaigns.id });
  const campaignId = created.id;

  const ids = file.stash.length > 0 ? await newStashIds(tx, file.stash.length) : [];
  const idMap = new Map(file.stash.map((entry, i) => [entry.oldId, ids[i]]));
  if (file.stash.length > 0) {
    await tx.insert(campaignItems).values(
      file.stash.map((entry, i) => ({ id: ids[i], campaignId, kind: entry.content.kind, data: entry.content.data, sortOrder: entry.sortOrder })),
    );
  }

  const { sessions, dropped } = catalogSessions(file, idMap);
  for (const s of sessions) await assertFieldSizes(s.data, tx);
  if (sessions.length > 0) {
    await tx.insert(gameSessions).values(
      sessions.map((s) => ({
        campaignId,
        userId: ownerId,
        sessionNumber: s.sessionNumber,
        title: s.title,
        location: s.location,
        gameLocation: s.gameLocation,
        status: "active" as const,
        started: false,
        date: null,
        data: s.data,
      })),
    );
  }

  await assertWithinBudget(tx, ownerId);
  const stash: Record<StashKind, number> = { quest: 0, equipment: 0, npc: 0, enemy: 0, place: 0 };
  for (const entry of file.stash) stash[entry.content.kind] += 1;
  return { campaignId, sessions: sessions.length, stash, dropped };
}

/** The admin's own catalog campaigns, drafts included, not in the trash. */
export async function listMyCatalogCampaigns(adminId: string): Promise<CatalogCampaignAdminRow[]> {
  const rows = await db
    .select({ ...SUMMARY_COLUMNS, status: campaigns.catalogStatus, updatedAt: campaigns.updatedAt })
    .from(campaigns)
    .where(and(eq(campaigns.userId, adminId), isNotNull(campaigns.catalogStatus), isNull(campaigns.deletedAt)))
    .orderBy(asc(campaigns.name), asc(campaigns.id));
  return rows.map((r) => ({ ...toSummary(r), status: r.status ?? "draft", updatedAt: r.updatedAt }));
}

/** The admin sets the status or language of one of their catalog campaigns. Null when there is no such campaign. */
export async function updateCatalogCampaign(id: number, adminId: string, input: UpdateCatalogCampaignInput): Promise<{ id: number; status: CatalogStatus; lang: Locale } | null> {
  const [row] = await db
    .update(campaigns)
    .set({
      ...(input.status !== undefined ? { catalogStatus: input.status } : {}),
      ...(input.lang !== undefined ? { catalogLang: input.lang } : {}),
      updatedAt: new Date(),
    })
    .where(and(eq(campaigns.id, id), eq(campaigns.userId, adminId), isNotNull(campaigns.catalogStatus), isNull(campaigns.deletedAt)))
    .returning({ id: campaigns.id, status: campaigns.catalogStatus, lang: campaigns.catalogLang });
  if (!row || !row.status || !row.lang) return null;
  return { id: row.id, status: row.status, lang: row.lang };
}

/** The admin moves one of their campaigns into the catalog as a draft (moveCampaignToCatalog). */
export async function moveToCatalog(id: number, adminId: string, lang: Locale): Promise<CatalogMove | { refused: CatalogMoveRefusal }> {
  return db.$client.begin((tx) => moveCampaignToCatalog(tx, id, adminId, lang));
}

/** Whether the user's campaign is in the catalog; `trashed`: among those in the trash. */
export async function isCatalogCampaign(id: number, userId: string, options: { trashed?: boolean } = {}): Promise<boolean> {
  const rows = await db
    .select({ id: campaigns.id })
    .from(campaigns)
    .where(
      and(
        eq(campaigns.id, id),
        eq(campaigns.userId, userId),
        isNotNull(campaigns.catalogStatus),
        options.trashed ? isNotNull(campaigns.deletedAt) : isNull(campaigns.deletedAt),
      ),
    );
  return rows.length > 0;
}
