// Operations that the app and the operator's admin script (scripts/admin.mjs)
// both run, so that deleting an account or trashing a campaign by hand does
// exactly what the app does and the two cannot drift apart.
//
// Plain JavaScript on purpose: the admin script runs from the app image with
// node, which has no TypeScript step. The types are in shared-ops.d.mts. Each
// function takes a postgres.js transaction (the app passes the one from
// db.$client.begin) and changes nothing outside it.

/**
 * A moment as drizzle writes it to a `timestamp` column: the UTC wall time,
 * cast to timestamp in SQL. The app's other writes and its reads compare
 * these values, so they must match to the millisecond.
 */
function stamp(date) {
  return date.toISOString();
}

/**
 * Delete an account by anonymizing it. In one transaction:
 * - the person is removed: name, username (the display name), email, avatar and the OIDC link
 *   go, so the email is free and signing in again with the same login starts
 *   a fresh account; login history, auth sessions, exclusions, the chat's
 *   read marks and blocks and the frontend error rows tied to the user go too;
 * - the user's own campaigns go to the trash (a campaign without its DM is of
 *   no use to anyone), and their private characters with them;
 * - characters the user plays in other people's campaigns stay there, without
 *   a name on them, so the DM's game keeps its party.
 * The row itself stays (deleted_at set) so those characters keep an owner.
 * Returns what went: the sign-in providers whose links were removed, the
 * campaigns put in the trash, and how many characters and memberships.
 */
export async function anonymizeAccount(tx, userId, now = new Date()) {
  const at = stamp(now);
  await tx`
    UPDATE users
    SET name = NULL, username = NULL, email = NULL, email_verified = NULL, image = NULL,
        password_hash = NULL, oidc_sub = NULL, is_admin = false, preferences = '{}'::jsonb,
        deleted_at = ${at}::timestamp
    WHERE id = ${userId}
  `;
  const links = await tx`DELETE FROM accounts WHERE "userId" = ${userId} RETURNING provider`;
  await tx`DELETE FROM auth_sessions WHERE "userId" = ${userId}`;
  await tx`DELETE FROM login_history WHERE user_id = ${userId}`;
  await tx`UPDATE frontend_errors SET user_id = NULL WHERE user_id = ${userId}`;
  await tx`DELETE FROM campaign_bans WHERE user_id = ${userId}`;
  // An offer to hand a campaign over to them: nobody can accept it now.
  await tx`DELETE FROM campaign_transfers WHERE user_id = ${userId}`;
  // The chat: how far they had read and their blocks, both ways. The
  // messages they sent stay in the conversations, under the name the
  // others see (shownName: no display name now, the character's if any).
  await tx`DELETE FROM chat_reads WHERE user_id = ${userId}`;
  await tx`DELETE FROM chat_blocks WHERE blocker_id = ${userId} OR blocked_id = ${userId}`;

  const owned = await tx`
    UPDATE campaigns SET deleted_at = ${at}::timestamp, updated_at = ${at}::timestamp
    WHERE user_id = ${userId} AND deleted_at IS NULL
    RETURNING id
  `;
  const ownedIds = owned.map((c) => c.id);
  // Offers to hand their own campaigns over: the campaigns are in the trash
  // for good now, and an offer there cannot be accepted.
  await tx`DELETE FROM campaign_transfers t USING campaigns c WHERE c.id = t.campaign_id AND c.user_id = ${userId}`;
  // Characters in no campaign, or in one of the user's own, or in a campaign
  // already in the trash: to the trash. Characters in someone else's live
  // campaign stay where they are.
  const trashed = await tx`
    UPDATE characters SET deleted_at = ${at}::timestamp, updated_at = ${at}::timestamp
    WHERE user_id = ${userId}
      AND deleted_at IS NULL
      AND (
        campaign_id IS NULL
        OR campaign_id = ANY(${ownedIds}::int[])
        OR EXISTS (SELECT 1 FROM campaigns c WHERE c.id = characters.campaign_id AND c.deleted_at IS NOT NULL)
      )
  `;
  // Membership goes only where no character of theirs remains.
  const left = await tx`
    DELETE FROM campaign_players cp
    WHERE cp.user_id = ${userId}
      AND NOT EXISTS (
        SELECT 1 FROM characters ch
        WHERE ch.user_id = ${userId} AND ch.campaign_id = cp.campaign_id AND ch.deleted_at IS NULL
      )
  `;
  return {
    providers: [...new Set(links.map((l) => l.provider))],
    campaigns: ownedIds,
    characters: trashed.count,
    memberships: left.count,
  };
}

/**
 * Put a campaign in the trash with its live sessions, at one moment, so that
 * restoring it brings back exactly the sessions that went with it. With an
 * owner, only that user's campaign is touched (the DM in the app); with null,
 * any live campaign (the operator). Returns null when no live campaign matched.
 */
export async function trashCampaign(tx, campaignId, ownerId, now = new Date()) {
  const at = stamp(now);
  const owner = ownerId === null ? tx`` : tx`AND user_id = ${ownerId}`;
  const [row] = await tx`
    UPDATE campaigns SET deleted_at = ${at}::timestamp, updated_at = ${at}::timestamp
    WHERE id = ${campaignId} ${owner} AND deleted_at IS NULL
    RETURNING id, user_id, name
  `;
  if (!row) return null;
  const sessions = await tx`
    UPDATE game_sessions SET deleted_at = ${at}::timestamp, updated_at = ${at}::timestamp
    WHERE campaign_id = ${campaignId} AND deleted_at IS NULL
  `;
  return { id: row.id, userId: row.user_id, name: row.name, sessions: sessions.count };
}

/** The status a campaign gets when it moves into the catalog of ready campaigns (CATALOG_STATUSES). */
export const CATALOG_DRAFT = "draft";
/** The language a campaign moved in by the operator gets until an admin sets it (LOCALES). */
export const CATALOG_DEFAULT_LANG = "sv";

/**
 * Move a campaign into the catalog of ready campaigns, as a draft in the
 * language `lang`. Only a campaign of a live admin, with no players and no
 * character in it: a ready campaign is never played, so it holds nobody
 * else's data, and nothing can be handed over from it. The campaign loses its
 * share code and its open shop, and its live sessions become planned
 * (status active, not started), so nothing in it is locked or shown to
 * players. With an owner, only that user's campaign is moved (the admin in
 * the app); with null, any one (the operator). The campaign row is locked
 * first. Returns what moved, or why nothing did.
 */
export async function moveCampaignToCatalog(tx, campaignId, ownerId, lang) {
  const [row] = await tx`
    SELECT c.id, c.user_id, c.name, c.deleted_at, c.catalog_status
    FROM campaigns c WHERE c.id = ${campaignId}
    FOR UPDATE
  `;
  if (!row || (ownerId !== null && row.user_id !== ownerId)) return { refused: "missing" };
  if (row.deleted_at !== null) return { refused: "trashed" };
  if (row.catalog_status !== null) return { refused: "already" };
  const [admin] = await tx`SELECT 1 FROM users WHERE id = ${row.user_id} AND is_admin AND deleted_at IS NULL`;
  if (!admin) return { refused: "notAdmin" };
  const [player] = await tx`SELECT 1 FROM campaign_players WHERE campaign_id = ${campaignId} LIMIT 1`;
  if (player) return { refused: "players" };
  const [character] = await tx`SELECT 1 FROM characters WHERE campaign_id = ${campaignId} LIMIT 1`;
  if (character) return { refused: "characters" };
  await tx`
    UPDATE campaigns
    SET catalog_status = ${CATALOG_DRAFT}, catalog_lang = ${lang}, share_code = NULL, shop_size = NULL, updated_at = now()
    WHERE id = ${campaignId}
  `;
  const sessions = await tx`
    UPDATE game_sessions SET status = 'active', started = false
    WHERE campaign_id = ${campaignId} AND deleted_at IS NULL
  `;
  return { id: row.id, userId: row.user_id, name: row.name, sessions: sessions.count };
}

/**
 * The folders under the uploads tree whose files are the players' and the
 * wiki editors' own uploads (portraits, wiki images, and wiki images from
 * the first version). The imported gallery and the covers are also named by
 * file name in the code, which no database search sees.
 */
export const REMOVABLE_UPLOAD_DIRS = Object.freeze(["images/character/", "wiki/", "images/wiki/"]);

/**
 * Tables that hold no upload address: sign-in, membership, offers, logs,
 * slugs and the chat (plain text the players type, never an upload the app
 * wrote; searching every message for every file would also cost the most).
 */
export const NON_REFERENCE_TABLES = Object.freeze([
  "accounts",
  "auth_sessions",
  "verification_tokens",
  "login_history",
  "campaign_players",
  "campaign_bans",
  "campaign_transfers",
  "campaign_thefts",
  "campaign_shop_log",
  "campaign_shop_stock",
  "campaign_shop_haggles",
  "wiki_page_aliases",
  "frontend_errors",
  "chat_conversations",
  "chat_messages",
  "chat_reads",
  "chat_blocks",
  "book_downloads",
]);

/**
 * The tables with rows that contain the file name, and how many rows each.
 * A row refers to an upload by its address (/api/media/<path> or the older
 * /uploads/<path>) in a jsonb field or in wiki HTML, so each row is searched
 * as a whole, whatever its state: a character in the trash, a page, a stash
 * entry, the rules history. Every table in the schema is searched except the
 * ones above, so a new table is searched without anyone listing it.
 */
export async function uploadReferences(sql, fileName) {
  const tables = await sql`
    SELECT table_name AS name FROM information_schema.tables
    WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
      AND NOT (table_name = ANY(${[...NON_REFERENCE_TABLES]}::text[]))
    ORDER BY table_name
  `;
  const found = [];
  for (const { name } of tables) {
    const [{ n }] = await sql`
      SELECT count(*)::int AS n FROM ${sql(name)} r WHERE strpos(row_to_json(r)::text, ${fileName}) > 0
    `;
    if (n > 0) found.push({ table: name, rows: n });
  }
  return found;
}
