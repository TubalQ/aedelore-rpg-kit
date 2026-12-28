import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import { db } from "@/lib/db/client";
import { campaigns, characters } from "@/lib/db/schema";
import { CodedHttpError } from "@/lib/api/http-error";
import { assertWithinBudget } from "@/lib/api/data-budget";
import type { ApiErrorCode } from "@/lib/api/error-codes";
import { dataOf, type Row } from "@/lib/character/raw-data";
import { withRowIds } from "@/lib/character/row-id";

// The kernel of a player's action on characters: the shop, a give and
// a theft find the caller's character, lock the rows in one order and merge
// their patches through these parts. A rest and a drink use only the merge:
// they let the campaign's DM in as well, and keep their own lock
// (restCharacter, usePotion).
//
// LOCK ORDER. A transaction that locks more than one row takes them in this order, and a step is never taken after a later one:
//   1. stash entries (campaign_items), in id order: lockStashEntryForGive, lockStashForSave, updateStashEntry, deleteStashEntry, placeStashEntry,
//      shopBuyDm (lockStashEntryForShop, FOR NO KEY UPDATE) and setStashShop (the DM's edit of an item's price, stock and tick, its only lock).
//   2. sessions (game_sessions), in id order: lockStashForSave, syncNpcPlacements, syncPlacePlacements, acceptCampaignTransfer.
//   3. the campaign row:
//      - FOR UPDATE when who is in it changes (lockCampaign: join, leave, remove, revoke, a character entering, acceptCampaignTransfer);
//      - FOR SHARE to hold its state during an action (the shop's size and visit, also for a purchase of the DM's equipment, a haggle, dmReleaseLongRest);
//      dmSetShop takes it FOR UPDATE and then replaces the shop's stock rows (step 5), which waits for every purchase holding it FOR SHARE;
//      - FOR KEY SHARE for every other character action in it (lockCharacters).
//      An insert into a table that references campaigns (campaign_thefts, campaign_shop_log) takes FOR KEY SHARE by itself, so it belongs to this step: before the characters, never after. (A stash entry that resolveStashId creates is invisible to other transactions until commit, so locking it afterwards is safe.)
//   4. characters, in id order and in one statement: lockCharacters, lockOwnCharacter (and lockCampaignAndOwn), giveHeld, takeBackFromHolders, dmReleaseLongRest; restCharacter and usePotion lock only their own row.
//   5. the shop's stock row (campaign_shop_stock) of a catalog purchase, by settle's reserve (UPDATE ... WHERE stock >= quantity), only after the campaign FOR SHARE and the character.
//      An insert into campaign_shop_haggles (a haggle) takes FOR KEY SHARE on the campaign and the character it already holds.
// An unlocked read (findOwnCharacter) may come first; everything it found is checked again under the locks.

export type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
export type Conn = typeof db | Tx;

/** The database's clock in milliseconds: a steal bag's time is written and read by it, never by the app server's. */
export async function dbNowMs(conn: Conn): Promise<number> {
  const [row] = Array.from(await conn.execute(sql`SELECT (extract(epoch FROM clock_timestamp()) * 1000)::float8 AS ms`)) as { ms: number | string }[];
  return Number(row.ms);
}

/** A character row under its row lock, in the campaign the lock was taken for. */
export interface LockedCharacter {
  id: number;
  userId: string;
  name: string;
  campaignId: number | null;
  data: Row;
  /** The stored size of `data` (data_bytes). */
  bytes: number;
  /** Whether the race and class step is locked: while it is open, the owner may still pick a new race or class. */
  raceClassLocked: boolean;
}

/** The caller's live character, read without a lock; `campaignId` is its live campaign only. */
export interface OwnCharacter {
  id: number;
  name: string;
  data: Row;
  campaignId: number | null;
  dmUserId: string | null;
}

export type OwnInCampaign = OwnCharacter & { campaignId: number; dmUserId: string };

/** The refusal of an action by a character in no live campaign, per action. */
export type NotInCampaignCode = Extract<ApiErrorCode, "shopNotInCampaign" | "giveNotInCampaign" | "stealNotInCampaign">;

/** The user's live character with its live campaign and that campaign's DM, read without a lock; undefined when it is not theirs. */
export async function findOwnCharacter(conn: Conn, id: number, userId: string): Promise<OwnCharacter | undefined> {
  const [row] = await conn
    .select({ id: characters.id, name: characters.name, data: characters.data, campaignId: campaigns.id, dmUserId: campaigns.userId })
    .from(characters)
    .leftJoin(campaigns, and(eq(characters.campaignId, campaigns.id), isNull(campaigns.deletedAt)))
    .where(and(eq(characters.id, id), eq(characters.userId, userId), isNull(characters.deletedAt)));
  return row ? { ...row, data: dataOf(row.data) } : undefined;
}

/** The character in a live campaign with a DM. Throws 404 notFound when there is no character, 409 `code` outside a live campaign. */
export function requireInCampaign(own: OwnCharacter | undefined, code: NotInCampaignCode): OwnInCampaign {
  if (!own) throw new CodedHttpError(404, "notFound");
  const { campaignId, dmUserId } = own;
  if (campaignId == null || dmUserId == null) throw new CodedHttpError(409, code);
  return { ...own, campaignId, dmUserId };
}

/**
 * The live characters among `ids` that are in the campaign, locked in id
 * order in one statement. The campaign filter is part of the locking
 * statement, and Postgres checks it again after a wait for a row: a row
 * returned is in the campaign under the lock, and a row of another campaign
 * (or in the trash) is neither locked nor read.
 */
async function lockRows(tx: Tx, ids: readonly number[], campaignId: number): Promise<Map<number, LockedCharacter>> {
  const unique = [...new Set(ids)];
  if (unique.length === 0) return new Map();
  const rows = await tx
    .select({
      id: characters.id,
      userId: characters.userId,
      name: characters.name,
      campaignId: characters.campaignId,
      data: characters.data,
      bytes: characters.dataBytes,
      raceClassLocked: characters.raceClassLocked,
    })
    .from(characters)
    .where(and(inArray(characters.id, unique), eq(characters.campaignId, campaignId), isNull(characters.deletedAt)))
    .orderBy(characters.id)
    .for("update");
  return new Map(rows.map((r) => [r.id, { ...r, data: dataOf(r.data), bytes: r.bytes ?? 0 }]));
}

/**
 * Locks the characters among `ids` that are live in the live campaign
 * `campaignId` (LOCK ORDER step 3, then step 4): the campaign FOR KEY SHARE
 * first, so a change of who is in it (FOR UPDATE, which then writes to the
 * characters) waits for this action or this action for it, and never each
 * for the other. An id missing from the map is not in the campaign: each
 * caller turns that into its own refusal. Empty when the campaign is gone.
 */
export async function lockCharacters(tx: Tx, ids: readonly number[], campaignId: number): Promise<Map<number, LockedCharacter>> {
  const [campaign] = await tx
    .select({ id: campaigns.id })
    .from(campaigns)
    .where(and(eq(campaigns.id, campaignId), isNull(campaigns.deletedAt)))
    .for("key share");
  if (!campaign) return new Map();
  return lockRows(tx, ids, campaignId);
}

/**
 * The caller's character among the locked rows. Missing (moved, trashed or
 * handed over between the unlocked read and the lock), it is read again to
 * tell why: 404 notFound when it is no longer the caller's live character,
 * 409 `code` when it left the campaign.
 */
export async function requireLockedOwn(
  conn: Conn,
  locked: Map<number, LockedCharacter>,
  id: number,
  userId: string,
  code: NotInCampaignCode,
): Promise<LockedCharacter> {
  const row = locked.get(id);
  if (row && row.userId === userId) return row;
  if (!(await findOwnCharacter(conn, id, userId))) throw new CodedHttpError(404, "notFound");
  throw new CodedHttpError(409, code);
}

/**
 * The caller's character in its live campaign, under the row lock, with the
 * campaign row under `campaignLock` (FOR KEY SHARE by default; FOR SHARE to
 * hold the campaign's state, such as the shop's size, until commit). For an
 * action on one character; one with a stash entry reads the character
 * (findOwnCharacter), locks the entry and then calls lockCampaignAndOwn,
 * since the entry comes between the read and the character lock (LOCK ORDER).
 * Throws 404 notFound and 409 `opts.campaign`.
 */
export async function lockOwnCharacter(
  tx: Tx,
  id: number,
  userId: string,
  opts: { campaign: NotInCampaignCode; campaignLock?: "key share" | "share" },
): Promise<{ own: LockedCharacter; campaign: typeof campaigns.$inferSelect }> {
  const found = requireInCampaign(await findOwnCharacter(tx, id, userId), opts.campaign);
  return lockCampaignAndOwn(tx, found, userId, opts);
}

/**
 * The second half of lockOwnCharacter, for a character already read without
 * a lock (LOCK ORDER steps 3 and 4): the campaign it was in under
 * `campaignLock`, then the character's row, checked again under the lock. A
 * character that left the campaign or was trashed meanwhile gives 409
 * `opts.campaign` or 404 notFound.
 */
export async function lockCampaignAndOwn(
  tx: Tx,
  found: OwnInCampaign,
  userId: string,
  opts: { campaign: NotInCampaignCode; campaignLock?: "key share" | "share" },
): Promise<{ own: LockedCharacter; campaign: typeof campaigns.$inferSelect }> {
  const [campaign] = await tx
    .select()
    .from(campaigns)
    .where(and(eq(campaigns.id, found.campaignId), isNull(campaigns.deletedAt)))
    .for(opts.campaignLock ?? "key share");
  // Trashed between the read and the lock.
  if (!campaign) throw new CodedHttpError(409, opts.campaign);
  const locked = await lockRows(tx, [found.id], campaign.id);
  return { own: await requireLockedOwn(tx, locked, found.id, userId, opts.campaign), campaign };
}

/**
 * Merges `patch` into the character's data, key by key at the top level
 * (`data || patch`, rule 11), and returns the row, or null when the patch is
 * empty (nothing is written) or the row is gone.
 *
 * The caller already holds the row lock (lockCharacters, lockOwnCharacter, or
 * restCharacter's own) and built the patch from the locked row, so a whole-key
 * merge loses nothing here. The per-key merge of the sheet's maps is only
 * needed in updateCharacter, where a save without a base writes without a
 * lock. Without the lock the merge stays atomic, but the size before could be
 * out of date.
 *
 * A pack in the patch is stored with an id on every row (withRowIds):
 * the planners mint one for each row they add, and this fills in any a row
 * still lacks, whichever action wrote it.
 *
 * With the budget (the default), a write that makes the row bigger is checked
 * against the row owner's data budget: 413 accountOverBudget rolls the
 * transaction back (data-budget.ts). `budget: false` is for the writes that
 * must never be refused for it: a rest, and the steal try being spent.
 */
export async function mergeCharacterData(
  tx: Tx,
  id: number,
  patch: Row,
  opts: { budget?: boolean } = {},
): Promise<typeof characters.$inferSelect | null> {
  if (Object.keys(patch).length === 0) return null;
  const stored = "inventory" in patch ? { ...patch, inventory: withRowIds(patch.inventory) } : patch;
  const budget = opts.budget !== false;
  // Locking a row the transaction already holds again waits for nothing.
  const [before] = budget
    ? await tx.select({ bytes: characters.dataBytes, userId: characters.userId }).from(characters).where(eq(characters.id, id)).for("update")
    : [undefined];
  const [row] = await tx
    .update(characters)
    .set({ data: sql`${characters.data} || ${JSON.stringify(stored)}::jsonb`, updatedAt: new Date() })
    .where(eq(characters.id, id))
    .returning();
  if (!row) return null;
  if (before && (row.dataBytes ?? 0) > (before.bytes ?? 0)) await assertWithinBudget(tx, before.userId);
  return row;
}
