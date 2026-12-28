import { inArray, sql, type SQL } from "drizzle-orm";
import type { PgColumn, PgTable } from "drizzle-orm/pg-core";
import { db } from "@/lib/db/client";
import { campaignBans, campaignItems, campaignPlayers, campaigns, campaignShopHaggles, campaignShopStock, campaignTransfers, characters, gameSessions } from "@/lib/db/schema";
import { CHANGE_TABLES, type CampaignVersions, type ChangeTable } from "@/lib/realtime/tables";

// What the live stream reads from the database: who may
// follow a campaign, and a version per table of the campaign's rows. A row's
// xmin is the transaction that wrote its current version, so a table's
// version (a hash of its rows' keys and xmin) moves with every insert, update
// and delete, and not when a row is only locked. No row content is read.

/**
 * The users among `userIds` who may follow the campaign live: its DM and its
 * players, while it is not in the trash. An ARRAY of their ids as text.
 */
export function followersAmong(campaignId: number, userIds: readonly string[]): SQL {
  const ids = [...new Set(userIds)];
  return sql`ARRAY(
    SELECT ${campaigns.userId}::text FROM ${campaigns}
    WHERE ${campaigns.id} = ${campaignId} AND ${campaigns.deletedAt} IS NULL AND ${inArray(campaigns.userId, ids)}
    UNION
    SELECT ${campaignPlayers.userId}::text FROM ${campaignPlayers}
    WHERE ${campaignPlayers.campaignId} = ${campaignId} AND ${inArray(campaignPlayers.userId, ids)}
      AND EXISTS (SELECT 1 FROM campaigns live WHERE live.id = ${campaignId} AND live.deleted_at IS NULL)
  )`;
}

function rowsVersion(table: PgTable, key: PgColumn, where: SQL): SQL {
  return sql`(SELECT left(md5(coalesce(string_agg(${key}::text || ':' || ${table}.xmin::text, ',' ORDER BY ${key}), '')), 16) FROM ${table} WHERE ${where})`;
}

/** Each table's rows of one campaign, trashed ones included (a restore changes them too). */
const VERSION_OF: Record<ChangeTable, (campaignId: number) => SQL> = {
  game_sessions: (c) => rowsVersion(gameSessions, gameSessions.id, sql`${gameSessions.campaignId} = ${c}`),
  characters: (c) => rowsVersion(characters, characters.id, sql`${characters.campaignId} = ${c}`),
  campaign_players: (c) => rowsVersion(campaignPlayers, campaignPlayers.userId, sql`${campaignPlayers.campaignId} = ${c}`),
  campaign_items: (c) => rowsVersion(campaignItems, campaignItems.id, sql`${campaignItems.campaignId} = ${c}`),
  campaign_bans: (c) => rowsVersion(campaignBans, campaignBans.userId, sql`${campaignBans.campaignId} = ${c}`),
  campaigns: (c) => rowsVersion(campaigns, campaigns.id, sql`${campaigns.id} = ${c}`),
  campaign_transfers: (c) => rowsVersion(campaignTransfers, campaignTransfers.userId, sql`${campaignTransfers.campaignId} = ${c}`),
  campaign_shop_stock: (c) => rowsVersion(campaignShopStock, campaignShopStock.id, sql`${campaignShopStock.campaignId} = ${c}`),
  campaign_shop_haggles: (c) => rowsVersion(campaignShopHaggles, campaignShopHaggles.id, sql`${campaignShopHaggles.campaignId} = ${c}`),
};

const asIds = (value: unknown): Set<string> => new Set(Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : []);

/** May the user follow the campaign live: its DM, or a player in it. */
export async function canFollowCampaign(campaignId: number, userId: string): Promise<boolean> {
  const [row] = Array.from(await db.execute(sql`SELECT ${followersAmong(campaignId, [userId])} AS followers`));
  return asIds(row?.followers).has(userId);
}

/**
 * What a stream needs when it opens, in one query: every table's version, and
 * whether the user may (still) follow the campaign.
 */
export async function readCampaignLiveState(campaignId: number, userId: string): Promise<{ versions: CampaignVersions; follows: boolean }> {
  const columns = sql.join(CHANGE_TABLES.map((t) => sql`${VERSION_OF[t](campaignId)} AS ${sql.identifier(t)}`), sql`, `);
  const [row] = Array.from(await db.execute(sql`SELECT ${columns}, ${followersAmong(campaignId, [userId])} AS followers`));
  const versions = Object.fromEntries(CHANGE_TABLES.map((t) => [t, String(row?.[t] ?? "")])) as CampaignVersions;
  return { versions, follows: asIds(row?.followers).has(userId) };
}

/**
 * What a change means for the campaign's open streams, in one query however
 * many there are: the table's new version, and, when `userIds` is
 * given (a change that can end membership), who among them may still follow.
 */
export async function readCampaignChange(
  campaignId: number,
  table: ChangeTable,
  userIds: readonly string[] | null,
): Promise<{ version: string; followers: Set<string> | null }> {
  const followers = userIds ? sql`, ${followersAmong(campaignId, userIds)} AS followers` : sql``;
  const [row] = Array.from(await db.execute(sql`SELECT ${VERSION_OF[table](campaignId)} AS version${followers}`));
  return { version: String(row?.version ?? ""), followers: userIds ? asIds(row?.followers) : null };
}
