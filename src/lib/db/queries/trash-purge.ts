import { and, asc, isNotNull, lt, not, sql, type AnyColumn, type SQL } from "drizzle-orm";
import { db } from "@/lib/db/client";
import { campaigns, characters, chatMessages, gameSessions } from "@/lib/db/schema";
import { getSettingsStrict } from "@/lib/db/queries/app-settings";
import { permanentDeleteCampaign } from "@/lib/db/queries/campaigns";
import { permanentDeleteCharacter } from "@/lib/db/queries/characters";
import { permanentDeleteSession } from "@/lib/db/queries/sessions";
import { loggableError } from "@/lib/db/loggable-error";

// The trash is emptied after limits.trashDays: characters, campaigns and sessions that have been there
// longer are deleted for good, row by row through the same permanent deletes
// as the trash page, so a campaign takes its sessions, stash and members with
// it. The wiki trash is the admins' and stays until they empty it.
//
// A campaign whose DM deleted the account while it had players is held back,
// with its sessions: deleting the account puts the DM's campaigns in the
// trash, and the group would lose theirs for good after the period. It stays
// there, so the operator can still give it back. The hand-over to a player
// (campaign-transfer.ts) now exists and the account deletion
// page links to it; the hold stays until it is decided to lift it.
//
// A chat message someone removed keeps its row (the API never gives its text
// again) for the same period, and is then deleted for good.

const DAY_MS = 24 * 60 * 60 * 1000;
const PURGE_EVERY_MS = 60 * 60 * 1000;
/** Rows of each sort per run; what is left waits for the next run. */
const PURGE_BATCH = 200;
let lastPurge = 0;

export type PurgedCounts = { campaigns: number; sessions: number; characters: number; chatMessages: number };

/** Whether the campaign is held back: its DM deleted the account, and it has players. */
function held(campaignId: AnyColumn): SQL {
  return sql`exists (
    select 1 from campaigns hc join users hu on hu.id = hc.user_id
    where hc.id = ${campaignId} and hu.deleted_at is not null
      and exists (select 1 from campaign_players hp where hp.campaign_id = hc.id)
  )`;
}

/** The rows of a table that went to the trash before the cutoff, oldest first, except those `kept`. */
async function expired(
  table: typeof campaigns | typeof gameSessions | typeof characters,
  cutoff: Date,
  kept?: SQL,
): Promise<{ id: number; userId: string }[]> {
  return db
    .select({ id: table.id, userId: table.userId })
    .from(table)
    .where(and(isNotNull(table.deletedAt), lt(table.deletedAt, cutoff), kept ? not(kept) : undefined))
    .orderBy(asc(table.deletedAt))
    .limit(PURGE_BATCH);
}

async function deleteEach(rows: { id: number; userId: string }[], remove: (id: number, userId: string) => Promise<unknown>): Promise<number> {
  let deleted = 0;
  for (const row of rows) if ((await remove(row.id, row.userId)) !== null) deleted += 1;
  return deleted;
}

/**
 * Deletes for good what has been in the trash longer than limits.trashDays,
 * except a held campaign and its sessions. Campaigns first: their sessions
 * go with them and are not counted again. The period is read strictly: when
 * the settings cannot be read, this throws and deletes nothing, rather than
 * deleting by the default period, which can be shorter than the one set.
 */
export async function purgeTrash(now: Date = new Date()): Promise<PurgedCounts> {
  const { limits } = await getSettingsStrict();
  const cutoff = new Date(now.getTime() - limits.trashDays * DAY_MS);
  const campaignsDeleted = await deleteEach(await expired(campaigns, cutoff, held(campaigns.id)), permanentDeleteCampaign);
  const sessionsDeleted = await deleteEach(await expired(gameSessions, cutoff, held(gameSessions.campaignId)), permanentDeleteSession);
  const charactersDeleted = await deleteEach(await expired(characters, cutoff), permanentDeleteCharacter);
  const removedMessages = await db.execute(sql`
    DELETE FROM ${chatMessages} WHERE id IN (
      SELECT id FROM ${chatMessages} WHERE deleted_at IS NOT NULL AND deleted_at < ${cutoff.toISOString()}::timestamp
      ORDER BY deleted_at LIMIT ${PURGE_BATCH}
    )
  `);
  return { campaigns: campaignsDeleted, sessions: sessionsDeleted, characters: charactersDeleted, chatMessages: removedMessages.count };
}

/**
 * purgeTrash at most once an hour per process, as the error reports are
 * pruned (api/errors): run at sign-in and when the trash is listed. A failure
 * is logged and leaves the sign-in or the list alone; the next hour tries again.
 */
export async function purgeTrashHourly(): Promise<void> {
  if (Date.now() - lastPurge < PURGE_EVERY_MS) return;
  lastPurge = Date.now();
  try {
    const n = await purgeTrash();
    if (n.campaigns + n.sessions + n.characters + n.chatMessages > 0) {
      console.info(
        `[trash] deleted for good: ${n.campaigns} campaign(s), ${n.sessions} session(s), ${n.characters} character(s), ${n.chatMessages} removed chat message(s)`,
      );
    }
  } catch (err) {
    console.error("[trash] purge failed", loggableError(err));
  }
}
