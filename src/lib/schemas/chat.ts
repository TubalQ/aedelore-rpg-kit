import { z } from "zod";

// ---------------------------------------------------------------------------
// The campaign chat: people in a campaign write to each other, text
// only. The group conversation holds the DM and every player; a direct
// conversation holds two of them and nobody else, not even the DM. The DM may
// whisper one message to several players at once, which becomes one message
// in each player's direct conversation with the DM. Never reachable with an
// MCP token: the chat is between the people at the table, not their AI.
// ---------------------------------------------------------------------------

/** The longest message, in characters (the database's CHECK counts the same). */
export const CHAT_MESSAGE_MAX = 2000;

/** Messages per page of a conversation. */
export const CHAT_PAGE_SIZE = 50;

/** Messages one account may send in a day (rolling 24 hours, all campaigns). */
export const CHAT_DAILY_MAX = 1000;

/** Sends per account in a short window, against a stuck key or a script. */
export const CHAT_BURST = { limit: 10, windowMs: 10_000 } as const;

/** The most players one whisper may go to. */
export const CHAT_WHISPER_MAX = 50;

/** Unread messages are counted up to this; the badge shows "99+" above it. */
export const CHAT_UNREAD_CAP = 99;

/** The two kinds of conversation, as the database's CHECK takes them. */
export const CHAT_KINDS = ["group", "direct"] as const;
export type ChatKind = (typeof CHAT_KINDS)[number];

/** The group conversation, where a direct one names the other person. */
export const CHAT_GROUP = "group";

/** Who a conversation is with, as the page and the API name it: "group" or the other person's id. */
export const ChatWithSchema = z.union([z.literal(CHAT_GROUP), z.uuid()]);
export type ChatWith = z.infer<typeof ChatWithSchema>;

const MessageBodySchema = z
  .string()
  .trim()
  .min(1)
  .max(CHAT_MESSAGE_MAX);

/**
 * POST /api/campaigns/[id]/chat/messages. `to` is "group" or the people the
 * message goes to: one for a direct message, several for the DM's whisper.
 * `clientId` is made by the page once per message, so a retry of the same
 * send never makes a second message.
 */
export const SendChatMessageSchema = z.object({
  to: z.union([z.literal(CHAT_GROUP), z.array(z.uuid()).min(1).max(CHAT_WHISPER_MAX)]),
  body: MessageBodySchema,
  clientId: z.uuid(),
});
export type SendChatMessageInput = z.infer<typeof SendChatMessageSchema>;

/** POST /api/campaigns/[id]/chat/read: everything up to `lastId` in the conversation is read. */
export const MarkChatReadSchema = z.object({
  with: ChatWithSchema,
  lastId: z.number().int().positive(),
});
export type MarkChatReadInput = z.infer<typeof MarkChatReadSchema>;

/** POST /api/campaigns/[id]/chat/blocks: block a person in the campaign. */
export const BlockChatUserSchema = z.object({ userId: z.uuid() });
export type BlockChatUserInput = z.infer<typeof BlockChatUserSchema>;

/**
 * PATCH /api/campaigns/[id]/chat, the DM only: pause the chat or turn it
 * back on. While it is paused the players do not see it at all; the DM
 * still reads and writes, and the players see that when it is back on.
 */
export const ChatPauseSchema = z.object({ paused: z.boolean() }).strict();
export type ChatPauseInput = z.infer<typeof ChatPauseSchema>;

/** A message's id (bigserial), from a path segment or a query string. */
export const ChatMessageIdSchema = z.coerce.number().int().positive().max(Number.MAX_SAFE_INTEGER);

/** GET .../chat/messages: `with` and, for an older page, `before` (a message id). */
export const ChatPageQuerySchema = z.object({
  with: ChatWithSchema,
  before: ChatMessageIdSchema.optional(),
});

/** Someone in the campaign, as the chat shows them: never the account name from the sign-in. */
export interface ChatPerson {
  id: string;
  role: "dm" | "player";
  /** Their character's name in this campaign, if they have one there. */
  characterName: string | null;
  /** Their display name, if they have set one. */
  displayName: string | null;
}

/** One conversation in the list, with what is unread for the reader. */
export interface ChatThreadSummary {
  with: ChatWith;
  unread: number;
  /** The newest message's id and time, or null before the first. */
  lastId: number | null;
  lastAt: string | null;
}

/** GET /api/campaigns/[id]/chat. */
export interface ChatSummary {
  me: string;
  isDm: boolean;
  /**
   * The DM has paused the chat. A player then gets no people, conversations
   * or blocks, and the page shows no chat; the DM's summary is as always.
   */
  paused: boolean;
  /** The others in the campaign, the DM first. */
  people: ChatPerson[];
  /** The group, then one per person in `people`. */
  threads: ChatThreadSummary[];
  /** The people this account has blocked, in any campaign. */
  blocked: string[];
}

/** A message as the API gives it: a removed message has no text. */
export interface ChatMessage {
  id: number;
  senderId: string;
  body: string | null;
  removed: boolean;
  createdAt: string;
}

/** GET .../chat/messages: one page, oldest first, and the senders' names. */
export interface ChatPage {
  messages: ChatMessage[];
  /** Older messages exist before the first one here. */
  more: boolean;
  /** Everyone who sent a message on the page, also those no longer in the campaign. */
  senders: ChatPerson[];
  /**
   * The reader's chat summary, on the newest page only (no `before`): one
   * request brings a conversation and the unread counts after a new message.
   */
  summary?: ChatSummary;
}

/** POST .../chat/read: the summary with the conversation read. */
export interface ChatRead {
  ok: true;
  summary: ChatSummary;
}

/** POST .../chat/messages: the messages made, one per conversation. */
export interface ChatSent {
  messages: { id: number; with: ChatWith }[];
}
