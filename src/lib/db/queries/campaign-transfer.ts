import { and, eq, sql } from "drizzle-orm";
import { db } from "@/lib/db/client";
import { campaignPlayers, campaignTransfers, campaigns, characters, gameSessions } from "@/lib/db/schema";
import { CodedHttpError } from "@/lib/api/http-error";
import { budgetExceeded, accountDataBytes } from "@/lib/api/data-budget";
import { getSettings } from "./app-settings";
import { lockCampaign } from "./campaigns";

// Handing a campaign over to one of its members. A campaign keeps exactly one owner, its DM, and every owner
// check stays as it is: the DM offers the campaign to a member, the member
// accepts or declines, and the DM can withdraw the offer. A campaign has at
// most one open offer (campaign_transfers, keyed by the campaign), and the
// offer hangs on the member's row in campaign_players, so it goes when the
// member leaves or is removed.

export interface TransferOffer {
  campaignId: number;
  userId: string;
  createdAt: Date;
}

/**
 * The DM offers their live campaign to one of its members. 404 when the
 * campaign is not the DM's or the user is not a member with a live account,
 * 409 transferPending when the campaign already has an open offer.
 */
export async function offerCampaignTransfer(campaignId: number, dmUserId: string, toUserId: string): Promise<TransferOffer> {
  return db.transaction(async (tx) => {
    await lockCampaign(tx, campaignId);
    const [own] = Array.from(await tx.execute(sql`
      SELECT 1 FROM campaigns WHERE id = ${campaignId} AND user_id = ${dmUserId} AND deleted_at IS NULL
    `));
    if (!own) throw new CodedHttpError(404, "campaignNotFound");
    const [member] = Array.from(await tx.execute(sql`
      SELECT 1 FROM campaign_players cp JOIN users u ON u.id = cp.user_id
      WHERE cp.campaign_id = ${campaignId} AND cp.user_id = ${toUserId} AND u.deleted_at IS NULL
    `));
    if (!member) throw new CodedHttpError(404, "campaignOrPlayerNotFound");
    const [offer] = await tx
      .insert(campaignTransfers)
      .values({ campaignId, userId: toUserId })
      .onConflictDoNothing({ target: campaignTransfers.campaignId })
      .returning();
    if (!offer) throw new CodedHttpError(409, "transferPending");
    return offer;
  });
}

/**
 * Closes the campaign's open offer: the DM withdraws it, or the member it is
 * for declines it. Says which; 404 transferNotFound when the caller has no
 * offer of this campaign to close.
 */
export async function closeCampaignTransfer(campaignId: number, userId: string): Promise<"withdrawn" | "declined"> {
  const [row] = Array.from(await db.execute<{ owner: string }>(sql`
    DELETE FROM campaign_transfers t
    USING campaigns c
    WHERE t.campaign_id = ${campaignId} AND c.id = t.campaign_id
      AND (c.user_id = ${userId} OR t.user_id = ${userId})
    RETURNING c.user_id::text AS owner
  `));
  if (!row) throw new CodedHttpError(404, "transferNotFound");
  return row.owner === userId ? "withdrawn" : "declined";
}

/**
 * The member accepts the offer, in one transaction with the campaign locked:
 * the campaign and all its sessions (the trash included) become the member's,
 * and with them its stash, which follows the campaign. The member's row in
 * campaign_players goes, since a DM has none, and the old DM's own characters
 * leave the campaign, so the old DM is no longer in it; they can join again
 * with the code. The new owner's campaign count and data budget are checked,
 * and a refusal rolls everything back. Two accepts at once: the second waits
 * for the lock and finds no offer (404 transferNotFound).
 */
export async function acceptCampaignTransfer(campaignId: number, userId: string): Promise<{ campaignId: number; previousOwner: string }> {
  const { limits } = await getSettings();
  return db.transaction(async (tx) => {
    // A session save locks its session rows and then writes the campaign row,
    // so the sessions are locked first here too, in the same id order, and two
    // such transactions wait for each other instead of deadlocking. A session
    // created meanwhile waits for the campaign lock (createSession) or is
    // moved by the UPDATE below, which sees it. Locks in the order of LOCK
    // ORDER (character-actions.ts).
    await tx.select({ id: gameSessions.id }).from(gameSessions).where(eq(gameSessions.campaignId, campaignId)).orderBy(gameSessions.id).for("update");
    await lockCampaign(tx, campaignId);
    const [offer] = Array.from(await tx.execute<{ owner: string }>(sql`
      SELECT c.user_id::text AS owner FROM campaigns c
      JOIN campaign_transfers t ON t.campaign_id = c.id
      WHERE c.id = ${campaignId} AND c.deleted_at IS NULL AND t.user_id = ${userId}
    `));
    if (!offer) throw new CodedHttpError(404, "transferNotFound");
    const previousOwner = offer.owner;

    const [{ n }] = Array.from(await tx.execute<{ n: number }>(sql`
      SELECT count(*)::int AS n FROM campaigns WHERE user_id = ${userId} AND catalog_status IS NULL
    `));
    if (n >= limits.campaignsPerUser) throw new CodedHttpError(409, "tooManyCampaigns", { max: limits.campaignsPerUser });
    const before = await accountDataBytes(tx, userId);

    const now = new Date();
    await tx.delete(campaignTransfers).where(eq(campaignTransfers.campaignId, campaignId));
    await tx.update(campaigns).set({ userId, updatedAt: now }).where(eq(campaigns.id, campaignId));
    await tx.update(gameSessions).set({ userId }).where(eq(gameSessions.campaignId, campaignId));
    await tx.delete(campaignPlayers).where(and(eq(campaignPlayers.campaignId, campaignId), eq(campaignPlayers.userId, userId)));
    // As detachOwnCharacter: the old DM held their own characters' locks.
    await tx
      .update(characters)
      .set({ campaignId: null, locksDmHeld: false, updatedAt: now })
      .where(and(eq(characters.campaignId, campaignId), eq(characters.userId, previousOwner)));

    const max = await budgetExceeded(tx, userId, before);
    if (max !== null) throw new CodedHttpError(409, "transferOverBudget", { max });
    return { campaignId, previousOwner };
  });
}
