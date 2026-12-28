import { eq, ne, and, or, isNull, isNotNull, sql, type SQL } from "drizzle-orm";
import { SessionDataSchema, sessionState, type CharacterRef, type SessionData, type SessionState, type SessionStatus } from "@/lib/schemas/session";
import { characterStashIds, getStashEntries, hydrateCharacterData, hydrateSessionData, type StashMap } from "@/lib/db/queries/stash";
import { getCampaignHoldings, getCampaignRoster } from "@/lib/db/queries/session-characters";
import { withCurrentNames, type CampaignRoster } from "@/lib/session/character-refs";
import { withPlayerHolders, type CharacterHoldings } from "@/lib/session/holders";
import {
  PLAYER_SUMMARY_KEYS,
  filterSessionForPlayer,
  shownRewardStashIds,
  shownStashIds,
  summarizeSessionForPlayer,
  type PlayerSessionSummary,
} from "@/lib/session/player-view";
import { db } from "@/lib/db/client";
import { trashCampaign } from "@/lib/db/shared-ops.mjs";
import { campaigns, campaignPlayers, campaignBans, gameSessions, characters } from "@/lib/db/schema";
import type { CampaignWithCounts, CampaignPlayer } from "@/lib/schemas/campaign";
import { CharacterDataSchema } from "@/lib/schemas/character";
import type { CharacterData } from "@/lib/schemas/character";
import { isCampaignNameConflict, isNameTakenInCampaign } from "./character-names";
import type { ApiErrorCode, ApiErrorParams } from "@/lib/api/error-codes";
import { playerHasAnotherCharacterIn } from "./characters";
import { newShareCode } from "@/lib/campaign/share-code";
import { CodedHttpError } from "@/lib/api/http-error";
import { getSettings } from "./app-settings";
import { canFollowCampaign } from "./campaign-live";
import { shownName } from "./shown-name";
import { markGroupReadOnJoin } from "./chat";

// The name of the member an offer to hand the campaign over is for, as the
// player list shows it: their display name, else their
// character in the campaign, else null (the page shows "unknown"). Never the
// name from the sign-in (users.name).
const TRANSFER_NAME = shownName(
  sql`tu.username`,
  sql`(SELECT tc.name FROM characters tc WHERE tc.campaign_id = c.id AND tc.user_id = tu.id AND tc.deleted_at IS NULL ORDER BY tc.id LIMIT 1)`,
);

export async function getCampaignsByUser(userId: string): Promise<CampaignWithCounts[]> {
  const dmRows = await db.execute(sql`
    SELECT c.*, 'dm' AS role,
      (SELECT COUNT(*) FROM game_sessions gs WHERE gs.campaign_id = c.id AND gs.deleted_at IS NULL) AS session_count,
      (SELECT COUNT(*) FROM campaign_players cp WHERE cp.campaign_id = c.id) AS player_count,
      (SELECT gs.id FROM game_sessions gs WHERE gs.campaign_id = c.id AND gs.deleted_at IS NULL AND gs.status = 'active' ORDER BY gs.session_number DESC LIMIT 1) AS last_active_session_id,
      t.user_id AS transfer_user_id, ${TRANSFER_NAME} AS transfer_name
    FROM campaigns c
    LEFT JOIN campaign_transfers t ON t.campaign_id = c.id
    LEFT JOIN users tu ON tu.id = t.user_id
    -- A ready campaign in the admin's catalog is listed in Publicerade
    -- kampanjer, not among the campaigns they play. (Nobody plays in one, so
    -- the player query below never finds one.)
    WHERE c.user_id = ${userId} AND c.deleted_at IS NULL AND c.catalog_status IS NULL
  `);

  const playerRows = await db.execute(sql`
    SELECT c.*, 'player' AS role,
      -- what the player sees (getPlayerCampaignView): the started and
      -- locked sessions, never a planned one.
      (SELECT COUNT(*) FROM game_sessions gs WHERE gs.campaign_id = c.id AND gs.deleted_at IS NULL
        AND (gs.status = 'locked' OR gs.started)) AS session_count,
      (SELECT COUNT(*) FROM campaign_players cp WHERE cp.campaign_id = c.id) AS player_count,
      (SELECT gs.id FROM game_sessions gs WHERE gs.campaign_id = c.id AND gs.deleted_at IS NULL AND gs.status = 'active' ORDER BY gs.session_number DESC LIMIT 1) AS last_active_session_id,
      -- A player sees only an offer to themselves.
      t.user_id AS transfer_user_id, ${TRANSFER_NAME} AS transfer_name
    FROM campaigns c
    JOIN campaign_players cp ON cp.campaign_id = c.id
    LEFT JOIN campaign_transfers t ON t.campaign_id = c.id AND t.user_id = ${userId}
    LEFT JOIN users tu ON tu.id = t.user_id
    WHERE cp.user_id = ${userId} AND c.deleted_at IS NULL
  `);

  const seen = new Set<number>();
  const allRows: typeof dmRows extends Iterable<infer T> ? T[] : never[] = [];
  for (const r of dmRows) {
    seen.add(r.id as number);
    allRows.push(r);
  }
  for (const r of playerRows) {
    if (!seen.has(r.id as number)) allRows.push(r);
  }
  allRows.sort((a, b) => new Date(b.updated_at as string).getTime() - new Date(a.updated_at as string).getTime());

  return allRows.map((r) => ({
    id: r.id as number,
    userId: r.user_id as string,
    name: r.name as string,
    description: r.description as string | null,
    // The invite code is the DM's to hand out: a player who could
    // read it could pass it on behind the DM's back.
    shareCode: r.role === "dm" ? (r.share_code as string | null) : null,
    createdAt: new Date(r.created_at as string),
    updatedAt: new Date(r.updated_at as string),
    deletedAt: r.deleted_at ? new Date(r.deleted_at as string) : null,
    catalogStatus: null,
    catalogLang: null,
    sessionCount: Number(r.session_count),
    playerCount: Number(r.player_count),
    role: r.role as "dm" | "player",
    lastActiveSessionId: r.last_active_session_id ? Number(r.last_active_session_id) : null,
    transferOffer: r.transfer_user_id
      ? { userId: r.transfer_user_id as string, name: (r.transfer_name as string | null) ?? null }
      : null,
  }));
}

export async function getCampaignById(id: number, userId: string) {
  const rows = await db
    .select()
    .from(campaigns)
    .where(
      and(
        eq(campaigns.id, id),
        eq(campaigns.userId, userId),
        isNull(campaigns.deletedAt),
      ),
    );
  return rows[0] ?? null;
}

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/**
 * Lock the campaign row for the rest of the transaction. Every change to
 * who is in a campaign (join, leave, remove, revoke, a character entering)
 * takes it first, so two of them never interleave: a join cannot slip in
 * after a revoke, nor a character attach after its player left.
 */
export async function lockCampaign(tx: Tx, campaignId: number): Promise<void> {
  await tx.execute(sql`SELECT id FROM campaigns WHERE id = ${campaignId} FOR UPDATE`);
}

export async function createCampaign(
  userId: string,
  name: string,
  description: string,
) {
  const rows = await db
    .insert(campaigns)
    .values({ userId, name, description })
    .returning();
  return rows[0];
}

export async function updateCampaign(
  id: number,
  userId: string,
  updates: { name?: string; description?: string },
) {
  const setClause: Record<string, unknown> = { updatedAt: new Date() };
  if (updates.name !== undefined) setClause.name = updates.name;
  if (updates.description !== undefined) setClause.description = updates.description;

  const rows = await db
    .update(campaigns)
    .set(setClause)
    .where(
      and(
        eq(campaigns.id, id),
        eq(campaigns.userId, userId),
        isNull(campaigns.deletedAt),
      ),
    )
    .returning();
  return rows[0] ?? null;
}

/**
 * The DM puts their campaign in the trash, with its live sessions, in one
 * transaction (trashCampaign in shared-ops.mjs, which the operator's admin
 * script runs too). Null when the user has no such live campaign.
 */
export async function softDeleteCampaign(id: number, userId: string): Promise<{ id: number } | null> {
  const trashed = await db.$client.begin((tx) => trashCampaign(tx, id, userId));
  return trashed ? { id: trashed.id } : null;
}

export async function getDeletedCampaigns(userId: string) {
  return db
    .select()
    .from(campaigns)
    .where(and(eq(campaigns.userId, userId), sql`${campaigns.deletedAt} IS NOT NULL`));
}

export async function restoreCampaign(id: number, userId: string) {
  const now = new Date();

  // Atomic: read the cascade timestamp and restore campaign + its sessions
  // in one transaction so a crash can't leave the campaign restored but its
  // sessions still hidden.
  return db.transaction(async (tx) => {
    // Capture the campaign's deletedAt so we restore ONLY sessions that were
    // cascade-deleted together with the campaign (same timestamp), not sessions
    // that were independently deleted earlier.
    const [existing] = await tx
      .select({ deletedAt: campaigns.deletedAt })
      .from(campaigns)
      .where(
        and(
          eq(campaigns.id, id),
          eq(campaigns.userId, userId),
          sql`${campaigns.deletedAt} IS NOT NULL`,
        ),
      );
    if (!existing) return null;

    const rows = await tx
      .update(campaigns)
      .set({ deletedAt: null, updatedAt: now })
      .where(
        and(
          eq(campaigns.id, id),
          eq(campaigns.userId, userId),
          sql`${campaigns.deletedAt} IS NOT NULL`,
        ),
      )
      .returning();

    if (rows[0] && existing.deletedAt) {
      await tx
        .update(gameSessions)
        .set({ deletedAt: null, updatedAt: now })
        .where(
          and(
            eq(gameSessions.campaignId, id),
            eq(gameSessions.deletedAt, existing.deletedAt),
          ),
        );
    }

    return rows[0] ?? null;
  });
}

export async function permanentDeleteCampaign(id: number, userId: string) {
  const rows = await db
    .delete(campaigns)
    .where(
      and(
        eq(campaigns.id, id),
        eq(campaigns.userId, userId),
        sql`${campaigns.deletedAt} IS NOT NULL`,
      ),
    )
    .returning();
  return rows[0] ?? null;
}

export async function generateShareCode(id: number, userId: string): Promise<string | null> {
  const campaign = await getCampaignById(id, userId);
  if (!campaign) return null;
  // A ready campaign is never opened to players.
  if (campaign.catalogStatus) throw new CodedHttpError(409, "campaignInCatalog");

  if (campaign.shareCode) return campaign.shareCode;

  // One statement: two clicks at once both see no code; the first one
  // sets it and the second gets the same code back instead of replacing it.
  const code = newShareCode();
  const [row] = await db
    .update(campaigns)
    .set({ shareCode: sql`coalesce(${campaigns.shareCode}, ${code})` })
    .where(eq(campaigns.id, id))
    .returning({ shareCode: campaigns.shareCode });

  return row?.shareCode ?? null;
}

/** The DM's live campaign, as the WHERE of an update the DM alone may make. */
function ownLiveCampaign(id: number, userId: string): SQL | undefined {
  return and(eq(campaigns.id, id), eq(campaigns.userId, userId), isNull(campaigns.deletedAt));
}

/**
 * "New code": the campaign gets a new invite code and everyone in it stays.
 * The old code stops working at once. The update locks the campaign row as
 * lockCampaign does, so a join in progress waits for it and then finds the
 * code changed. Null when the campaign is not the user's.
 */
export async function rotateShareCode(id: number, userId: string): Promise<string | null> {
  const [row] = await db
    .update(campaigns)
    .set({ shareCode: newShareCode() })
    .where(and(ownLiveCampaign(id, userId), isNull(campaigns.catalogStatus)))
    .returning({ shareCode: campaigns.shareCode });
  if (!row && (await getCampaignById(id, userId))?.catalogStatus) throw new CodedHttpError(409, "campaignInCatalog");
  return row?.shareCode ?? null;
}

/**
 * "Close invitations": the campaign has no code, so nobody joins with the old
 * one, and everyone in it stays. A new code opens it again
 * (generateShareCode). False when the campaign is not the user's.
 */
export async function closeShareCode(id: number, userId: string): Promise<boolean> {
  const rows = await db
    .update(campaigns)
    .set({ shareCode: null })
    .where(ownLiveCampaign(id, userId))
    .returning({ id: campaigns.id });
  return rows.length > 0;
}

/**
 * Clears the code and removes every player. The app offers rotate and close
 * instead; this stays as it is for the MCP's revoke_share_code, which tells
 * the DM that everyone is removed.
 */
export async function revokeShareCode(id: number, userId: string): Promise<boolean> {
  const campaign = await getCampaignById(id, userId);
  if (!campaign) return false;

  // Atomic: clearing the code, kicking players and detaching their
  // characters must all land together - a partial revoke would leave players
  // attached to a campaign whose invite was supposedly withdrawn.
  await db.transaction(async (tx) => {
    await lockCampaign(tx, id);
    await tx
      .update(campaigns)
      .set({ shareCode: null })
      .where(eq(campaigns.id, id));

    await tx
      .delete(campaignPlayers)
      .where(eq(campaignPlayers.campaignId, id));

    // Revoking kicks every player, so detach their characters too (mirrors
    // leaveCampaign / removePlayer). The DM's own attached character stays.
    await tx
      .update(characters)
      .set({ campaignId: null, updatedAt: new Date() })
      .where(
        and(
          eq(characters.campaignId, id),
          ne(characters.userId, campaign.userId),
        ),
      );
  });

  return true;
}

const CHARACTER_NAME_TAKEN = "character name taken in campaign";

export async function joinCampaign(
  shareCode: string,
  userId: string,
  characterId?: number,
): Promise<{ campaignId: number; campaignName: string } | { code: ApiErrorCode; params?: ApiErrorParams }> {
  const rows = await db
    .select()
    .from(campaigns)
    .where(
      and(
        eq(campaigns.shareCode, shareCode.toUpperCase()),
        isNull(campaigns.deletedAt),
      ),
    );

  const campaign = rows[0];
  if (!campaign) return { code: "inviteCodeInvalid" };
  if (campaign.userId === userId) return { code: "ownCampaign" };

  // Excluded by the DM: the code does not let them back in.
  const banned = await db
    .select({ userId: campaignBans.userId })
    .from(campaignBans)
    .where(and(eq(campaignBans.campaignId, campaign.id), eq(campaignBans.userId, userId)));
  if (banned.length > 0) return { code: "excludedFromCampaign" };

  const existing = await db
    .select()
    .from(campaignPlayers)
    .where(
      and(
        eq(campaignPlayers.campaignId, campaign.id),
        eq(campaignPlayers.userId, userId),
      ),
    );

  // Already a member: joining again with a character brings that character in
  // (a member whose character left, e.g. after the campaign sat in the trash,
  // got a 400 here). Without a character there is nothing to do.
  const alreadyMember = existing.length > 0;
  if (alreadyMember && characterId === undefined) return { campaignId: campaign.id, campaignName: campaign.name };

  // Atomic: join the campaign and attach the chosen character together so a
  // failure can't leave the player "in" the campaign with no character attached.
  const CHARACTER_UNAVAILABLE = "character unavailable";
  const JOIN_CLOSED = "invite closed meanwhile";
  const ONE_PER_CAMPAIGN = "one character per campaign";
  const CAMPAIGN_FULL = "campaign full";
  const { limits } = await getSettings();
  let takenName: string | null = null;
  try {
    await db.transaction(async (tx) => {
      // Under the campaign lock: still this code, still live, still not
      // excluded (a new code, a close, a revoke or a removal may have landed
      // since the check above).
      await lockCampaign(tx, campaign.id);
      const still = Array.from(await tx.execute(sql`
        SELECT 1 FROM campaigns c
        WHERE c.id = ${campaign.id} AND c.share_code = ${campaign.shareCode} AND c.deleted_at IS NULL
          AND NOT EXISTS (SELECT 1 FROM campaign_bans b WHERE b.campaign_id = c.id AND b.user_id = ${userId})
      `));
      if (still.length === 0) throw new Error(JOIN_CLOSED);
      if (!alreadyMember) {
        // Counted under the lock, so two joins at once cannot both take the
        // last place. The DM has no row here and is not counted.
        const [{ n }] = Array.from(await tx.execute<{ n: number }>(sql`
          SELECT count(*)::int AS n FROM campaign_players WHERE campaign_id = ${campaign.id}
        `));
        if (n >= limits.playersPerCampaign) throw new Error(CAMPAIGN_FULL);
        await tx
          .insert(campaignPlayers)
          .values({ campaignId: campaign.id, userId });
        // The group's history is not unread for someone who just came.
        await markGroupReadOnJoin(tx, campaign.id, userId);
      }

      // One character per player in a campaign.
      if (characterId !== undefined && (await playerHasAnotherCharacterIn(tx, campaign.id, userId, characterId))) {
        throw new Error(ONE_PER_CAMPAIGN);
      }

      // The character's name must be free in the campaign (character-names.ts).
      if (characterId !== undefined) {
        const [chosen] = await tx
          .select({ name: characters.name })
          .from(characters)
          .where(and(eq(characters.id, characterId), eq(characters.userId, userId), isNull(characters.deletedAt)));
        if (chosen && (await isNameTakenInCampaign(tx, campaign.id, chosen.name, characterId))) {
          takenName = chosen.name;
          throw new Error(CHARACTER_NAME_TAKEN);
        }
      }

      // Attach the chosen character so it enters the party and the DM can control
      // it. Owner-scoped, and only a character that is in no campaign: a character
      // is never silently moved out of another party.
      if (characterId !== undefined) {
        const attached = await tx
          .update(characters)
          .set({
            campaignId: campaign.id,
            // Locks the character brings in are the DM's from now on.
            locksDmHeld: sql`${characters.locksDmHeld} or ${characters.raceClassLocked} or ${characters.attributesLocked} or ${characters.abilitiesLocked}`,
            updatedAt: new Date(),
          })
          .where(
            and(
              eq(characters.id, characterId),
              eq(characters.userId, userId),
              isNull(characters.deletedAt),
              // Free: in no campaign, or in one that is in the trash.
              or(
                isNull(characters.campaignId),
                sql`exists (select 1 from ${campaigns} c where c.id = ${characters.campaignId} and c.deleted_at is not null)`,
              ),
            ),
          )
          .returning({ id: characters.id });
        // Roll the join back too: the player chose to join WITH this character.
        if (attached.length === 0) throw new Error(CHARACTER_UNAVAILABLE);
      }
    });
  } catch (err) {
    if (err instanceof Error && err.message === JOIN_CLOSED) return { code: "inviteCodeInvalid" };
    if (err instanceof Error && err.message === CHARACTER_UNAVAILABLE) return { code: "characterUnavailable" };
    if (err instanceof Error && err.message === ONE_PER_CAMPAIGN) return { code: "onePerCampaign" };
    if (err instanceof Error && err.message === CAMPAIGN_FULL) return { code: "campaignFull", params: { max: limits.playersPerCampaign } };
    // Taken before the check (said by name) or by a join at the same moment (the index).
    if (err instanceof Error && err.message === CHARACTER_NAME_TAKEN) return { code: "nameTaken", params: { name: (takenName ?? "").trim() } };
    if (isCampaignNameConflict(err)) return { code: "nameTaken", params: { name: "" } };
    throw err;
  }

  return { campaignId: campaign.id, campaignName: campaign.name };
}

export async function leaveCampaign(campaignId: number, userId: string): Promise<boolean> {
  // Atomic: leaving and detaching the player's characters happen together.
  return db.transaction(async (tx) => {
    await lockCampaign(tx, campaignId);
    const rows = await tx
      .delete(campaignPlayers)
      .where(
        and(
          eq(campaignPlayers.campaignId, campaignId),
          eq(campaignPlayers.userId, userId),
        ),
      )
      .returning();

    // Detach this player's characters from the campaign so they no longer appear
    // in the party / DM control after leaving.
    if (rows.length > 0) {
      await tx
        .update(characters)
        .set({ campaignId: null, updatedAt: new Date() })
        .where(and(eq(characters.campaignId, campaignId), eq(characters.userId, userId)));
    }

    return rows.length > 0;
  });
}

export async function getCampaignPlayers(
  campaignId: number,
  userId: string,
): Promise<CampaignPlayer[] | null> {
  const campaign = await db
    .select({ id: campaigns.id, userId: campaigns.userId })
    .from(campaigns)
    .where(and(eq(campaigns.id, campaignId), isNull(campaigns.deletedAt)));

  if (campaign.length === 0) return null;

  const isDm = campaign[0].userId === userId;
  if (!isDm) {
    const membership = await db
      .select()
      .from(campaignPlayers)
      .where(
        and(
          eq(campaignPlayers.campaignId, campaignId),
          eq(campaignPlayers.userId, userId),
        ),
      );
    if (membership.length === 0) return null;
  }

  const rows = await db.execute(sql`
    SELECT
      u.id,
      ${shownName(sql`u.username`, sql`c.name`)} AS username,
      cp.joined_at,
      u.deleted_at IS NOT NULL AS account_deleted,
      c.id AS character_id,
      c.name AS character_name,
      c.data AS character_data
    FROM users u
    JOIN campaign_players cp ON u.id = cp.user_id
    LEFT JOIN characters c ON c.user_id = u.id AND c.campaign_id = ${campaignId} AND c.deleted_at IS NULL
    WHERE cp.campaign_id = ${campaignId}
    ORDER BY cp.joined_at, cp.id
  `);

  return Array.from(rows).map((r) => {
    const data = r.character_data as Record<string, unknown> | null;
    return {
      id: r.id as string,
      username: r.username as string | null,
      joinedAt: new Date(r.joined_at as string),
      accountDeleted: r.account_deleted === true,
      character: r.character_id
        ? {
            id: r.character_id as number,
            name: r.character_name as string,
            race: (data?.race as string) ?? null,
            class: (data?.class as string) ?? null,
          }
        : null,
    };
  });
}

export interface CampaignCharacter {
  id: number;
  name: string;
  playerName: string | null;
  playerId: string;
  data: CharacterData;
  xp: number;
  xpSpent: number;
  raceClassLocked: boolean;
  attributesLocked: boolean;
  abilitiesLocked: boolean;
  /** The DM's own character in their own campaign. */
  isOwn: boolean;
}

export async function getCampaignCharacters(
  campaignId: number,
  dmUserId: string,
): Promise<CampaignCharacter[] | null> {
  const campaign = await getCampaignById(campaignId, dmUserId);
  if (!campaign) return null;

  const rows = await db.execute(sql`
    SELECT
      c.id, c.name, c.data, c.xp, c.xp_spent,
      c.race_class_locked, c.attributes_locked, c.abilities_locked,
      c.user_id = ${dmUserId} AS is_own,
      u.id AS player_id, ${shownName(sql`u.username`, sql`c.name`)} AS player_name
    FROM characters c
    JOIN users u ON c.user_id = u.id
    WHERE c.campaign_id = ${campaignId} AND c.deleted_at IS NULL
    ORDER BY c.name
  `);

  const party = Array.from(rows).map((r) => {
    const parsed = CharacterDataSchema.safeParse(r.data ?? {});
    return { r, data: parsed.success ? parsed.data : CharacterDataSchema.parse({}) };
  });
  // Only the stash entries the party holds.
  const stash = await getStashEntries(campaignId, party.flatMap((c) => characterStashIds(c.data)));
  return party.map(({ r, data }) => ({
    id: r.id as number,
    name: r.name as string,
    playerName: r.player_name as string | null,
    playerId: r.player_id as string,
    data: hydrateCharacterData(data, stash),
    xp: r.xp as number,
    xpSpent: r.xp_spent as number,
    raceClassLocked: r.race_class_locked as boolean,
    attributesLocked: r.attributes_locked as boolean,
    abilitiesLocked: r.abilities_locked as boolean,
    isOwn: r.is_own as boolean,
  }));
}

/**
 * The DM takes their own character out of their own campaign. Players
 * leave with "Leave campaign"; the DM has no membership row, so this is their
 * way out. The DM held the locks, so they are released to the DM as owner.
 */
export async function detachOwnCharacter(campaignId: number, characterId: number, dmUserId: string): Promise<boolean> {
  const campaign = await getCampaignById(campaignId, dmUserId);
  if (!campaign) return false;
  const rows = await db
    .update(characters)
    .set({ campaignId: null, locksDmHeld: false, updatedAt: new Date() })
    .where(
      and(
        eq(characters.id, characterId),
        eq(characters.userId, dmUserId),
        eq(characters.campaignId, campaignId),
        isNull(characters.deletedAt),
      ),
    )
    .returning({ id: characters.id });
  return rows.length > 0;
}

export interface PlayerCampaignView {
  campaign: {
    id: number;
    name: string;
    description: string | null;
    dmName: string | null;
  };
  party: { name: string; race: string | null; class: string | null }[];
  myCharacter: {
    id: number;
    name: string;
    xp: number;
    xpSpent: number;
    /**
     * What the DM has handed this character and it still holds, wherever it was
     * given (a session card, the stash, the DM's panel). The player's own data,
     * with the stash's current names.
     */
    held: { items: { name: string; description: string }[]; equipment: { name: string; type: string; rarity: string | null }[] };
  } | null;
  sessions: PlayerSessionView[];
}

/** One session the player sees, with its data (filtered by the route in the whole view, as players are shown it otherwise). */
export interface PlayerSessionView {
  id: number;
  sessionNumber: number;
  title: string | null;
  date: string | null;
  status: string;
  /** Started or locked: the players never see a planned session. */
  state: SessionState;
  data: Record<string, unknown>;
}

/**
 * One session in the player's list (?view=summary): which parts its card
 * has and what was handed to the character, and the data, as players are
 * shown it, of a started (unlocked) session only. A locked session's data is
 * read when its card is opened (getPlayerSessionView).
 */
export interface PlayerSessionEntry extends Omit<PlayerSessionView, "data">, PlayerSessionSummary {
  data: Record<string, unknown> | null;
}

/** The player view as the player's page reads it: the sessions as PlayerSessionEntry. */
export interface PlayerCampaignSummaryView extends Omit<PlayerCampaignView, "sessions"> {
  sessions: PlayerSessionEntry[];
}

/**
 * The sessions players see: the started and the
 * locked ones, never a planned one (playersSeeSession says the same of one
 * session's state).
 */
function shownToPlayers(campaignId: number): SQL {
  return sql`${gameSessions.campaignId} = ${campaignId} AND ${gameSessions.deletedAt} IS NULL
    AND (${gameSessions.status} = 'locked' OR ${gameSessions.started})`;
}

const sessionColumns = {
  id: gameSessions.id,
  sessionNumber: gameSessions.sessionNumber,
  title: gameSessions.title,
  date: gameSessions.date,
  status: gameSessions.status,
  started: gameSessions.started,
};

/** A session's columns as the player views answer them: its state in place of `started`. */
function withState<T extends { status: SessionStatus; started: boolean }>(row: T): Omit<T, "started"> & { state: SessionState } {
  const { started: _started, ...columns } = row;
  return { ...columns, state: sessionState(row) };
}

/** Who reads the player view: a member, or the DM (for "view as player"), with their character in it. */
interface PlayerReader {
  character: { id: number; name: string; xp: number; xpSpent: number; data: CharacterData } | null;
  /** The player is their character, as the player-view route filters by it. */
  viewer: CharacterRef | null;
}

/**
 * The reader, or null for anyone who is neither in the campaign nor its DM,
 * and for everyone while the campaign is in the trash: the same people who may
 * follow it live (canFollowCampaign).
 */
async function playerReader(campaignId: number, playerId: string): Promise<PlayerReader | null> {
  if (!(await canFollowCampaign(campaignId, playerId))) return null;

  const myCharRow = await db.execute(sql`
    SELECT ch.id, ch.name, ch.xp, ch.xp_spent, ch.data
    FROM characters ch
    WHERE ch.campaign_id = ${campaignId}
      AND ch.user_id = ${playerId}
      AND ch.deleted_at IS NULL
    LIMIT 1
  `);
  const myChar = Array.from(myCharRow)[0];
  if (!myChar) return { character: null, viewer: null };
  const character = {
    id: myChar.id as number,
    name: myChar.name as string,
    xp: (myChar.xp as number) ?? 0,
    xpSpent: (myChar.xp_spent as number) ?? 0,
    data: CharacterDataSchema.safeParse(myChar.data ?? {}).data ?? CharacterDataSchema.parse({}),
  };
  return { character, viewer: { id: character.id, name: character.name } };
}

/** The DM's own character in the campaign, the first one, for the DM's name when they have no display name. */
const dmCharacterName = sql`(SELECT dc.name FROM characters dc WHERE dc.campaign_id = c.id AND dc.user_id = c.user_id AND dc.deleted_at IS NULL ORDER BY dc.id LIMIT 1)`;

/** The campaign's heading and party for the player view; null when the campaign is in the trash. */
async function playerCampaignHeading(campaignId: number): Promise<Pick<PlayerCampaignView, "campaign" | "party"> | null> {
  const campaignRows = await db.execute(sql`
    SELECT c.id, c.name, c.description, ${shownName(sql`u.username`, dmCharacterName)} AS dm_name
    FROM campaigns c
    JOIN users u ON c.user_id = u.id
    WHERE c.id = ${campaignId} AND c.deleted_at IS NULL
  `);
  const camp = Array.from(campaignRows)[0];
  if (!camp) return null;

  // Race and class only: the rest of the party's sheets stays in the database.
  const partyRows = await db.execute(sql`
    SELECT ch.name, ch.data->>'race' AS race, ch.data->>'class' AS class
    FROM characters ch
    WHERE ch.campaign_id = ${campaignId} AND ch.deleted_at IS NULL
    ORDER BY ch.name
  `);
  return {
    campaign: {
      id: camp.id as number,
      name: camp.name as string,
      description: camp.description as string | null,
      dmName: camp.dm_name as string | null,
    },
    party: Array.from(partyRows).map((r) => ({
      name: r.name as string,
      race: (r.race as string | null) ?? null,
      class: (r.class as string | null) ?? null,
    })),
  };
}

/** The stash ids of what the character holds: the player's summary shows their current names. */
function heldStashIds(reader: PlayerReader): number[] {
  const data = reader.character?.data;
  return [...(data?.questItems ?? []).map((q) => q.stashId), ...(data?.dmEquipment ?? []).map((e) => e.stashId)].filter(
    (id): id is number => id !== undefined,
  );
}

function playerCharacter(reader: PlayerReader, stash: StashMap): PlayerCampaignView["myCharacter"] {
  const ch = reader.character;
  if (!ch) return null;
  const data = hydrateCharacterData(ch.data, stash);
  return {
    id: ch.id,
    name: ch.name,
    xp: ch.xp,
    xpSpent: ch.xpSpent,
    held: {
      items: data.questItems.map((q) => ({ name: q.name, description: q.description })),
      equipment: data.dmEquipment.map((e) => ({ name: e.name, type: e.type, rarity: e.rarity ?? null })),
    },
  };
}

/**
 * A session's data with what the players are shown before the filter: the
 * holders as the players are shown them, read from the characters, and the
 * characters' current names. With `stash`, also the stash's current
 * content, so players see an item's or a place's current name and description
 * (and a scene's place by its current name).
 */
function asPlayersSee(data: SessionData, roster: CampaignRoster, players: readonly CharacterHoldings[], stash?: StashMap): SessionData {
  return withPlayerHolders(withCurrentNames(stash ? hydrateSessionData(data, stash) : data, roster), players);
}

const parseSessionData = (data: unknown): SessionData => SessionDataSchema.safeParse(data ?? {}).data ?? SessionDataSchema.parse({});

/**
 * The whole player view, which the MCP reads: every session the player sees
 * with all its data (the route filters it for the player).
 */
export async function getPlayerCampaignView(
  campaignId: number,
  playerId: string,
): Promise<PlayerCampaignView | null> {
  // Medlem i kampanjen, eller dess DM (för "visa som spelare"-förhandsgranskning)
  const reader = await playerReader(campaignId, playerId);
  if (!reader) return null;
  const heading = await playerCampaignHeading(campaignId);
  if (!heading) return null;

  const [sessionRows, roster, holdings] = await Promise.all([
    db
      .select({ ...sessionColumns, data: gameSessions.data })
      .from(gameSessions)
      .where(shownToPlayers(campaignId))
      .orderBy(gameSessions.sessionNumber),
    getCampaignRoster(campaignId),
    getCampaignHoldings([campaignId]),
  ]);
  const players = holdings.get(campaignId) ?? [];
  // safeParse: one session with bad data made the whole player view a 500.
  const sessions = sessionRows.map((r) => ({ row: r, data: parseSessionData(r.data) }));

  // Only the stash entries the player is shown: those of what the route lets
  // through (with the holders as the players are shown them and their current
  // names, which decide it), and those the character holds. The rest of the
  // stash stays in the database.
  const stash = await getStashEntries(campaignId, [
    ...sessions.flatMap((s) => shownStashIds(asPlayersSee(s.data, roster, players), reader.viewer)),
    ...heldStashIds(reader),
  ]);

  return {
    ...heading,
    myCharacter: playerCharacter(reader, stash),
    sessions: sessions.map(({ row: { data: _stored, ...columns }, data }) => ({
      ...withState(columns),
      data: asPlayersSee(data, roster, players, stash),
    })),
  };
}

/**
 * The player view for the player's page: the locked sessions as list
 * entries, read from PLAYER_SUMMARY_KEYS of their data only, and the started
 * ones with all of it, everything as the player is shown it.
 */
export async function getPlayerCampaignSummaryView(
  campaignId: number,
  playerId: string,
): Promise<PlayerCampaignSummaryView | null> {
  const reader = await playerReader(campaignId, playerId);
  if (!reader) return null;
  const heading = await playerCampaignHeading(campaignId);
  if (!heading) return null;

  // Only these parts of a locked session's data leave the database.
  const summaryParts = sql.join(PLAYER_SUMMARY_KEYS.map((k) => sql`${k}::text, ${gameSessions.data}->${k}::text`), sql`, `);
  const [lockedRows, activeRows, roster, holdings] = await Promise.all([
    db
      .select({ ...sessionColumns, parts: sql<Record<string, unknown>>`jsonb_build_object(${summaryParts})` })
      .from(gameSessions)
      .where(and(shownToPlayers(campaignId), eq(gameSessions.status, "locked"))),
    db
      .select({ ...sessionColumns, data: gameSessions.data })
      .from(gameSessions)
      .where(and(shownToPlayers(campaignId), ne(gameSessions.status, "locked"))),
    getCampaignRoster(campaignId),
    getCampaignHoldings([campaignId]),
  ]);
  const players = holdings.get(campaignId) ?? [];
  const viewer = reader.viewer;
  const locked = lockedRows.map(({ parts, ...columns }) => ({ columns: withState(columns), data: parseSessionData(parts), full: false }));
  const active = activeRows.map(({ data, ...columns }) => ({ columns: withState(columns), data: parseSessionData(data), full: true }));
  // A session that was locked between the two reads is in both: once is enough.
  const seen = new Set<number>();
  const sessions = [...locked, ...active]
    .filter((s) => !seen.has(s.columns.id) && seen.add(s.columns.id))
    .sort((a, b) => a.columns.sessionNumber - b.columns.sessionNumber);

  // As in the whole view: the entries of what the player is shown (of a
  // locked session, its items and equipment), and those the character holds.
  const stash = await getStashEntries(campaignId, [
    ...sessions.flatMap((s) => (s.full ? shownStashIds : shownRewardStashIds)(asPlayersSee(s.data, roster, players), viewer)),
    ...heldStashIds(reader),
  ]);

  return {
    ...heading,
    myCharacter: playerCharacter(reader, stash),
    sessions: sessions.map(({ columns, data, full }) => {
      const shown = asPlayersSee(data, roster, players, stash);
      return {
        ...columns,
        ...summarizeSessionForPlayer(shown, viewer),
        data: full ? filterSessionForPlayer(shown, viewer, columns.state) : null,
      };
    }),
  };
}

/**
 * One session as the player is shown it, as in the whole player view: null
 * for anyone who is neither in the campaign nor its DM and while the campaign
 * is in the trash, and `session: null` for a session the players do not see
 * (another campaign's, a draft, in the trash).
 */
export async function getPlayerSessionView(
  campaignId: number,
  sessionId: number,
  playerId: string,
): Promise<{ session: PlayerSessionView | null } | null> {
  const reader = await playerReader(campaignId, playerId);
  if (!reader) return null;
  const [rows, roster, holdings] = await Promise.all([
    db
      .select({ ...sessionColumns, data: gameSessions.data })
      .from(gameSessions)
      .where(and(eq(gameSessions.id, sessionId), shownToPlayers(campaignId))),
    getCampaignRoster(campaignId),
    getCampaignHoldings([campaignId]),
  ]);
  const row = rows[0];
  if (!row) return { session: null };
  const players = holdings.get(campaignId) ?? [];
  const data = parseSessionData(row.data);
  const stash = await getStashEntries(campaignId, shownStashIds(asPlayersSee(data, roster, players), reader.viewer));
  const { data: _stored, ...columns } = withState(row);
  return { session: { ...columns, data: filterSessionForPlayer(asPlayersSee(data, roster, players, stash), reader.viewer, columns.state) } };
}

export async function removePlayer(
  campaignId: number,
  playerId: string,
  dmUserId: string,
  options: { newCode?: boolean } = {},
): Promise<boolean> {
  const campaign = await getCampaignById(campaignId, dmUserId);
  if (!campaign) return false;

  // Atomic: removing the player and detaching their characters together.
  return db.transaction(async (tx) => {
    await lockCampaign(tx, campaignId);
    const rows = await tx
      .delete(campaignPlayers)
      .where(
        and(
          eq(campaignPlayers.campaignId, campaignId),
          eq(campaignPlayers.userId, playerId),
        ),
      )
      .returning();

    // Detach the removed player's characters from the campaign. Their locks
    // stay, and the player is excluded so the code no longer lets them in.
    if (rows.length > 0) {
      await tx
        .update(characters)
        .set({ campaignId: null, updatedAt: new Date() })
        .where(and(eq(characters.campaignId, campaignId), eq(characters.userId, playerId)));
      await tx.insert(campaignBans).values({ campaignId, userId: playerId }).onConflictDoNothing();
      // Remove, then a new code: only the DM sees the code, so the removed
      // player cannot come back on another account with the old one. Closed
      // invitations stay closed.
      if (options.newCode) {
        await tx
          .update(campaigns)
          .set({ shareCode: newShareCode() })
          .where(and(eq(campaigns.id, campaignId), isNotNull(campaigns.shareCode)));
      }
    }

    return rows.length > 0;
  });
}

export interface ExcludedPlayer {
  id: string;
  username: string | null;
  bannedAt: Date;
}

/** The players the DM has excluded from the campaign, or null if not the DM's. */
export async function getExcludedPlayers(campaignId: number, dmUserId: string): Promise<ExcludedPlayer[] | null> {
  const campaign = await getCampaignById(campaignId, dmUserId);
  if (!campaign) return null;
  const rows = await db.execute(sql`
    SELECT u.id, ${shownName(sql`u.username`)} AS username, b.banned_at
    FROM campaign_bans b
    JOIN users u ON u.id = b.user_id
    WHERE b.campaign_id = ${campaignId}
    ORDER BY b.banned_at
  `);
  return Array.from(rows).map((r) => ({
    id: r.id as string,
    username: r.username as string | null,
    bannedAt: new Date(r.banned_at as string),
  }));
}

/** Lift an exclusion: the player can join again with the share code. */
export async function liftExclusion(campaignId: number, playerId: string, dmUserId: string): Promise<boolean> {
  const campaign = await getCampaignById(campaignId, dmUserId);
  if (!campaign) return false;
  const rows = await db
    .delete(campaignBans)
    .where(and(eq(campaignBans.campaignId, campaignId), eq(campaignBans.userId, playerId)))
    .returning({ userId: campaignBans.userId });
  return rows.length > 0;
}

// ─── Campaign item box (förråd) ──────────────────────────────

