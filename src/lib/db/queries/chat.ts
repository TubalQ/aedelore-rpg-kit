import { and, eq, inArray, isNull, sql, type SQL } from "drizzle-orm";
import { db } from "@/lib/db/client";
import { CodedHttpError } from "@/lib/api/http-error";
import { campaigns, users } from "@/lib/db/schema";
import { followersAmong } from "./campaign-live";
import { shownName } from "./shown-name";
import {
  CHAT_DAILY_MAX,
  CHAT_GROUP,
  CHAT_PAGE_SIZE,
  CHAT_UNREAD_CAP,
  type ChatMessage,
  type ChatPage,
  type ChatPerson,
  type ChatSent,
  type ChatSummary,
  type ChatThreadSummary,
  type ChatWith,
  type SendChatMessageInput,
} from "@/lib/schemas/chat";

// The campaign chat's reads and writes. Who may do what is decided
// here, from who is in the campaign now (followersAmong, the live stream's
// rule): the group is for every member, the DM and the players; a direct
// conversation only for its two people while both are members. Nobody else
// reaches a direct conversation by any route or id, not the DM either. A
// campaign in the trash, a removed player and a DM who handed the campaign
// over are not members, so they lose the chat at once. While the DM has
// paused the chat, a player can neither read nor write in it, and their
// summary is empty; the DM goes on as always.

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/**
 * A player who joins starts with the group read up to its newest message:
 * the history stays readable, but the badge counts only what comes
 * after the join. Run in the join's transaction. GREATEST keeps a later mark
 * of someone who was in the campaign before and comes back.
 */
export async function markGroupReadOnJoin(tx: Tx, campaignId: number, userId: string): Promise<void> {
  await tx.execute(sql`
    INSERT INTO chat_reads (conversation_id, user_id, last_read_id)
    SELECT conv.id, ${userId}::uuid, max(m.id)
    FROM chat_conversations conv
    JOIN chat_messages m ON m.conversation_id = conv.id
    WHERE conv.campaign_id = ${campaignId} AND conv.kind = 'group'
    GROUP BY conv.id
    ON CONFLICT (conversation_id, user_id)
    DO UPDATE SET last_read_id = GREATEST(chat_reads.last_read_id, EXCLUDED.last_read_id), updated_at = now()
  `);
}

type Row = Record<string, unknown>;

const rows = async (query: SQL): Promise<Row[]> => Array.from(await db.execute(query));

const asIds = (value: unknown): Set<string> =>
  new Set(Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : []);

const iso = (value: unknown): string => new Date(value as string).toISOString();

const uuidArray = (ids: readonly string[]): SQL => sql`ARRAY[${sql.join(ids.map((id) => sql`${id}`), sql`, `)}]::uuid[]`;

/** Who among `ids` is in the campaign, its DM, whose accounts are deleted, and whether the DM has paused the chat. */
interface Standing {
  members: Set<string>;
  dm: string | null;
  deleted: Set<string>;
  paused: boolean;
}

async function standing(campaignId: number, ids: readonly string[]): Promise<Standing> {
  const [row] = await rows(sql`
    SELECT ${followersAmong(campaignId, ids)} AS members,
      (SELECT user_id::text FROM campaigns WHERE id = ${campaignId} AND deleted_at IS NULL) AS dm,
      ARRAY(SELECT id::text FROM ${users} WHERE ${inArray(users.id, [...ids])} AND deleted_at IS NOT NULL) AS deleted,
      COALESCE((SELECT chat_paused FROM campaigns WHERE id = ${campaignId} AND deleted_at IS NULL), false) AS paused
  `);
  return {
    members: asIds(row?.members),
    dm: typeof row?.dm === "string" ? row.dm : null,
    deleted: asIds(row?.deleted),
    paused: row?.paused === true,
  };
}

/** The caller must be in the campaign; otherwise it does not exist for them. */
function requireMember(s: Standing, me: string): void {
  if (!s.members.has(me)) throw new CodedHttpError(404, "campaignNotFound");
}

/** A member who may use the chat now: the DM always, a player only while the chat is not paused. */
function requireOpenChat(s: Standing, me: string): void {
  requireMember(s, me);
  if (s.paused && s.dm !== me) throw new CodedHttpError(403, "chatPaused");
}

/** The conversation `withWho` names for `me`, as a condition on the alias `conv`. */
function conversationIs(campaignId: number, me: string, withWho: ChatWith): SQL {
  if (withWho === CHAT_GROUP) return sql`conv.campaign_id = ${campaignId} AND conv.kind = 'group'`;
  return sql`conv.campaign_id = ${campaignId} AND conv.kind = 'direct'
    AND conv.user_low = LEAST(${me}::uuid, ${withWho}::uuid) AND conv.user_high = GREATEST(${me}::uuid, ${withWho}::uuid)`;
}

/** Throws unless `me` may read the conversation: a member, and for a direct one, so is the other person. */
async function requireConversation(campaignId: number, me: string, withWho: ChatWith): Promise<void> {
  const direct = withWho !== CHAT_GROUP;
  const s = await standing(campaignId, direct ? [me, withWho] : [me]);
  requireOpenChat(s, me);
  if (direct && (withWho === me || !s.members.has(withWho))) throw new CodedHttpError(404, "chatNotFound");
}

/** A message whose sender `me` has not blocked. */
const notBlockedBy = (me: string, sender: SQL): SQL =>
  sql`NOT EXISTS (SELECT 1 FROM chat_blocks b WHERE b.blocker_id = ${me}::uuid AND b.blocked_id = ${sender})`;

/** Who someone is in the campaign, for the alias `u` (users) and `camp` (the campaign row). */
const personColumns = (campaignId: number): SQL => sql`
  u.id::text AS id,
  u.id = camp.user_id AS is_dm,
  (SELECT ch.name FROM characters ch
    WHERE ch.campaign_id = ${campaignId} AND ch.user_id = u.id AND ch.deleted_at IS NULL
    ORDER BY ch.id LIMIT 1) AS character_name,
  ${shownName(sql`u.username`)} AS display_name`;

const toPerson = (r: Row): ChatPerson => ({
  id: r.id as string,
  role: r.is_dm === true ? "dm" : "player",
  characterName: (r.character_name as string | null) ?? null,
  displayName: (r.display_name as string | null) ?? null,
});

const byName = (p: ChatPerson): string => (p.characterName ?? p.displayName ?? "").toLowerCase();

/**
 * The reader's chat in a campaign: the others in it (the DM first), the
 * group and one conversation per person with what is unread, and whom the
 * reader has blocked. Null when the reader is not in the campaign. A player
 * in a campaign whose chat is paused gets nothing but that it is paused: no
 * names and no unread counts.
 */
export async function readChatSummary(campaignId: number, me: string): Promise<ChatSummary | null> {
  const memberRows = await rows(sql`
    WITH camp AS (SELECT id, user_id, chat_paused FROM campaigns WHERE id = ${campaignId} AND deleted_at IS NULL),
    members AS (
      SELECT camp.user_id AS id FROM camp
      UNION
      SELECT cp.user_id FROM campaign_players cp JOIN camp ON cp.campaign_id = camp.id
    )
    SELECT ${personColumns(campaignId)}, u.deleted_at IS NOT NULL AS deleted, camp.chat_paused AS paused
    FROM members m JOIN users u ON u.id = m.id CROSS JOIN camp
  `);
  const meRow = memberRows.find((r) => r.id === me);
  if (!meRow) return null;
  const isDm = meRow.is_dm === true;
  const paused = meRow.paused === true;
  if (paused && !isDm) return { me, isDm, paused, people: [], threads: [], blocked: [] };
  const people = memberRows
    .filter((r) => r.id !== me && r.deleted !== true)
    .map(toPerson)
    .sort((a, b) => (a.role === b.role ? byName(a).localeCompare(byName(b)) : a.role === "dm" ? -1 : 1));

  const conversations = await rows(sql`
    SELECT conv.id, conv.kind, conv.user_low::text AS user_low, conv.user_high::text AS user_high,
      (SELECT count(*)::int FROM (
        SELECT 1 FROM chat_messages m
        WHERE m.conversation_id = conv.id AND m.id > COALESCE(r.last_read_id, 0) AND m.sender_id <> ${me}::uuid
          AND m.deleted_at IS NULL AND ${notBlockedBy(me, sql`m.sender_id`)}
        LIMIT ${CHAT_UNREAD_CAP + 1}
      ) x) AS unread,
      last.id AS last_id, last.created_at AS last_at
    FROM chat_conversations conv
    LEFT JOIN chat_reads r ON r.conversation_id = conv.id AND r.user_id = ${me}::uuid
    LEFT JOIN LATERAL (
      SELECT m.id, m.created_at FROM chat_messages m
      WHERE m.conversation_id = conv.id AND ${notBlockedBy(me, sql`m.sender_id`)}
      ORDER BY m.id DESC LIMIT 1
    ) last ON true
    WHERE conv.campaign_id = ${campaignId}
      AND (conv.kind = 'group' OR ${me}::uuid IN (conv.user_low, conv.user_high))
  `);
  const thread = (withWho: ChatWith, r: Row | undefined): ChatThreadSummary => ({
    with: withWho,
    unread: Number(r?.unread ?? 0),
    lastId: r?.last_id == null ? null : Number(r.last_id),
    lastAt: r?.last_at == null ? null : iso(r.last_at),
  });
  const other = (r: Row): string => (r.user_low === me ? (r.user_high as string) : (r.user_low as string));
  const threads = [
    thread(CHAT_GROUP, conversations.find((r) => r.kind === "group")),
    ...people.map((p) => thread(p.id, conversations.find((r) => r.kind === "direct" && other(r) === p.id))),
  ];

  const blocked = await rows(sql`SELECT blocked_id::text AS id FROM chat_blocks WHERE blocker_id = ${me}::uuid ORDER BY created_at`);
  return {
    me,
    isDm,
    paused,
    people,
    threads,
    blocked: blocked.map((r) => r.id as string),
  };
}

/**
 * One page of a conversation, oldest first: the newest CHAT_PAGE_SIZE, or
 * those before the message `before`. A removed message has no text, and the
 * messages of people the reader has blocked are left out.
 */
export async function readChatPage(campaignId: number, me: string, withWho: ChatWith, before?: number): Promise<ChatPage> {
  await requireConversation(campaignId, me, withWho);
  const page = await rows(sql`
    SELECT m.id, m.sender_id::text AS sender_id, CASE WHEN m.deleted_at IS NULL THEN m.body END AS body,
      m.deleted_at IS NOT NULL AS removed, m.created_at
    FROM chat_messages m JOIN chat_conversations conv ON conv.id = m.conversation_id
    WHERE ${conversationIs(campaignId, me, withWho)}
      ${before === undefined ? sql`` : sql`AND m.id < ${before}`}
      AND ${notBlockedBy(me, sql`m.sender_id`)}
    ORDER BY m.id DESC
    LIMIT ${CHAT_PAGE_SIZE + 1}
  `);
  const more = page.length > CHAT_PAGE_SIZE;
  const messages: ChatMessage[] = page
    .slice(0, CHAT_PAGE_SIZE)
    .reverse()
    .map((r) => ({
      id: Number(r.id),
      senderId: r.sender_id as string,
      body: r.removed === true ? null : (r.body as string),
      removed: r.removed === true,
      createdAt: iso(r.created_at),
    }));
  const senderIds = [...new Set(messages.map((m) => m.senderId))];
  const senders =
    senderIds.length === 0
      ? []
      : (await rows(sql`
          SELECT ${personColumns(campaignId)}
          FROM users u CROSS JOIN (SELECT user_id FROM campaigns WHERE id = ${campaignId}) camp
          WHERE u.id = ANY(${uuidArray(senderIds)})
        `)).map(toPerson);
  return { messages, more, senders };
}

/** Where each message of an earlier send with this clientId went, in this campaign. */
async function sentBefore(campaignId: number, me: string, clientId: string): Promise<ChatSent["messages"]> {
  const found = await rows(sql`
    SELECT m.id, conv.kind, conv.user_low::text AS user_low, conv.user_high::text AS user_high
    FROM chat_messages m JOIN chat_conversations conv ON conv.id = m.conversation_id
    WHERE m.sender_id = ${me}::uuid AND m.client_id = ${clientId}::uuid AND conv.campaign_id = ${campaignId}
    ORDER BY m.id
  `);
  return found.map((r) => ({
    id: Number(r.id),
    with: r.kind === "group" ? CHAT_GROUP : r.user_low === me ? (r.user_high as string) : (r.user_low as string),
  }));
}

/**
 * Refuses a direct message between people where either has blocked the
 * other. A whisper to several is refused whole, without saying to whom.
 */
async function checkBlocks(me: string, to: readonly string[]): Promise<void> {
  const found = await rows(sql`
    SELECT blocker_id::text AS blocker FROM chat_blocks
    WHERE (blocker_id = ${me}::uuid AND blocked_id = ANY(${uuidArray(to)}))
       OR (blocked_id = ${me}::uuid AND blocker_id = ANY(${uuidArray(to)}))
  `);
  if (found.length === 0) return;
  if (to.length > 1) throw new CodedHttpError(403, "chatWhisperUnavailable");
  if (found.some((r) => r.blocker === me)) throw new CodedHttpError(403, "chatYouBlocked");
  throw new CodedHttpError(403, "chatDirectUnavailable");
}

/** Refuses a send that takes the account past CHAT_DAILY_MAX messages in the last 24 hours. */
async function checkDailyCap(me: string, adding: number): Promise<void> {
  const [row] = await rows(sql`
    SELECT count(*)::int AS n FROM chat_messages
    WHERE sender_id = ${me}::uuid AND created_at > LOCALTIMESTAMP - interval '1 day'
  `);
  if (Number(row?.n ?? 0) + adding > CHAT_DAILY_MAX) throw new CodedHttpError(429, "chatDailyLimit", { max: CHAT_DAILY_MAX });
}

/**
 * Sends a message: to the group, to one person, or (the DM only) the same
 * text to several players, one message in each one's conversation with the
 * DM. The sender and every recipient must be in the campaign, checked again
 * in the statement that writes the messages. A send with a clientId that was
 * already used answers with the messages it made then.
 */
export async function sendChatMessage(campaignId: number, me: string, input: SendChatMessageInput): Promise<ChatSent> {
  const to = input.to === CHAT_GROUP ? null : [...new Set(input.to.map((id) => id.toLowerCase()))];
  if (to?.includes(me)) throw new CodedHttpError(400, "chatSelf");
  const everyone = [me, ...(to ?? [])];
  const s = await standing(campaignId, everyone);
  requireOpenChat(s, me);

  const earlier = await sentBefore(campaignId, me, input.clientId);
  if (earlier.length > 0) return { messages: earlier };

  if (to && to.length > 1 && s.dm !== me) throw new CodedHttpError(403, "chatWhisperDmOnly");
  if (to?.some((id) => !s.members.has(id) || s.deleted.has(id))) throw new CodedHttpError(409, "chatRecipientGone");
  if (to) await checkBlocks(me, to);
  await checkDailyCap(me, to?.length ?? 1);

  await db.transaction(async (tx) => {
    const which = to
      ? sql`conv.campaign_id = ${campaignId} AND conv.kind = 'direct' AND (conv.user_low, conv.user_high) IN (
          SELECT LEAST(${me}::uuid, r), GREATEST(${me}::uuid, r) FROM unnest(${uuidArray(to)}) r)`
      : sql`conv.campaign_id = ${campaignId} AND conv.kind = 'group'`;
    if (to) {
      await tx.execute(sql`
        INSERT INTO chat_conversations (campaign_id, kind, user_low, user_high)
        SELECT ${campaignId}, 'direct', LEAST(${me}::uuid, r), GREATEST(${me}::uuid, r) FROM unnest(${uuidArray(to)}) r
        ON CONFLICT (campaign_id, user_low, user_high) WHERE kind = 'direct' DO NOTHING
      `);
    } else {
      await tx.execute(sql`
        INSERT INTO chat_conversations (campaign_id, kind) VALUES (${campaignId}, 'group')
        ON CONFLICT (campaign_id) WHERE kind = 'group' DO NOTHING
      `);
    }
    await tx.execute(sql`
      INSERT INTO chat_messages (conversation_id, sender_id, body, client_id)
      SELECT conv.id, ${me}::uuid, ${input.body}, ${input.clientId}::uuid
      FROM chat_conversations conv
      WHERE ${which}
        AND cardinality(${followersAmong(campaignId, everyone)}) = ${everyone.length}
        AND EXISTS (SELECT 1 FROM campaigns c WHERE c.id = ${campaignId} AND (NOT c.chat_paused OR c.user_id = ${me}::uuid))
      ON CONFLICT (conversation_id, sender_id, client_id) DO NOTHING
    `);
  });

  const sent = await sentBefore(campaignId, me, input.clientId);
  // Fewer than asked: the DM paused the chat or someone left the campaign
  // meanwhile (what a parallel retry with the same clientId made counts as sent).
  if (sent.length < (to?.length ?? 1)) {
    const now = await standing(campaignId, [me]);
    if (now.members.has(me)) requireOpenChat(now, me);
    throw new CodedHttpError(409, "chatRecipientGone");
  }
  return { messages: sent };
}

/**
 * Removes a message: its sender may, and the DM may remove any message in
 * the group. The row stays with deleted_at set and its text is never given
 * out again. False when there is no such message the caller may remove.
 */
export async function removeChatMessage(campaignId: number, me: string, messageId: number): Promise<boolean> {
  requireOpenChat(await standing(campaignId, [me]), me);
  const done = await rows(sql`
    UPDATE chat_messages m SET deleted_at = COALESCE(m.deleted_at, now() AT TIME ZONE 'UTC')
    FROM chat_conversations conv
    WHERE m.id = ${messageId} AND conv.id = m.conversation_id AND conv.campaign_id = ${campaignId}
      AND (m.sender_id = ${me}::uuid
        OR (conv.kind = 'group' AND EXISTS (
          SELECT 1 FROM campaigns c WHERE c.id = ${campaignId} AND c.user_id = ${me}::uuid AND c.deleted_at IS NULL)))
    RETURNING m.id
  `);
  return done.length > 0;
}

/** Marks the conversation read up to `lastId` (never past its newest message, never backwards). */
export async function markChatRead(campaignId: number, me: string, withWho: ChatWith, lastId: number): Promise<void> {
  await requireConversation(campaignId, me, withWho);
  await db.execute(sql`
    INSERT INTO chat_reads (conversation_id, user_id, last_read_id, updated_at)
    SELECT conv.id, ${me}::uuid, LEAST(${lastId}::bigint, top.max_id), LOCALTIMESTAMP
    FROM chat_conversations conv
    CROSS JOIN LATERAL (SELECT max(m.id) AS max_id FROM chat_messages m WHERE m.conversation_id = conv.id) top
    WHERE ${conversationIs(campaignId, me, withWho)} AND top.max_id IS NOT NULL
    ON CONFLICT (conversation_id, user_id) DO UPDATE
      SET last_read_id = GREATEST(chat_reads.last_read_id, EXCLUDED.last_read_id), updated_at = EXCLUDED.updated_at
  `);
}

/** Blocks someone the caller meets in this campaign; the block holds in every campaign. */
export async function blockChatUser(campaignId: number, me: string, other: string): Promise<void> {
  if (other === me) throw new CodedHttpError(400, "chatSelf");
  const s = await standing(campaignId, [me, other]);
  requireOpenChat(s, me);
  if (!s.members.has(other)) throw new CodedHttpError(404, "chatNotFound");
  await db.execute(sql`
    INSERT INTO chat_blocks (blocker_id, blocked_id) VALUES (${me}::uuid, ${other}::uuid)
    ON CONFLICT DO NOTHING
  `);
}

/** Lifts the caller's block of someone (nothing when there is none). */
export async function unblockChatUser(campaignId: number, me: string, other: string): Promise<void> {
  requireOpenChat(await standing(campaignId, [me]), me);
  await db.execute(sql`DELETE FROM chat_blocks WHERE blocker_id = ${me}::uuid AND blocked_id = ${other}::uuid`);
}

/**
 * The campaign's DM pauses the chat or turns it back on, and gets their
 * summary. Anyone else, and a campaign in the trash, is refused as for the
 * DM's other controls. The change to the campaign's row is the live signal
 * that hides or shows the chat on the players' pages.
 */
export async function setChatPaused(campaignId: number, me: string, paused: boolean): Promise<ChatSummary> {
  const [row] = await db
    .update(campaigns)
    .set({ chatPaused: paused })
    .where(and(eq(campaigns.id, campaignId), eq(campaigns.userId, me), isNull(campaigns.deletedAt)))
    .returning({ id: campaigns.id });
  if (!row) throw new CodedHttpError(404, "notFoundOrNotDm");
  const summary = await readChatSummary(campaignId, me);
  if (!summary) throw new CodedHttpError(404, "notFoundOrNotDm");
  return summary;
}
