import {
  pgTable,
  serial,
  bigserial,
  text,
  timestamp,
  integer,
  bigint,
  boolean,
  jsonb,
  varchar,
  uniqueIndex,
  index,
  primaryKey,
  uuid,
  customType,
  check,
  date,
  foreignKey,
  unique,
  type AnyPgColumn,
} from "drizzle-orm/pg-core";
import { sql, type SQL } from "drizzle-orm";
import { PLACE_NAME_INDEX, STASH_KINDS, type StashKind } from "@/lib/schemas/stash";
import { SESSION_STATUSES, type SessionStatus } from "@/lib/schemas/session";
import { WIKI_SLUG_PATTERN, WIKI_TRANSLATION_KINDS, type WikiTranslationKind } from "@/lib/schemas/wiki";
import { DISPLAY_NAME_MAX, DISPLAY_NAME_MIN } from "@/lib/schemas/display-name";
import { STEAL_STEPS, type StealStep } from "@/lib/schemas/steal";
import { CHAT_KINDS, CHAT_MESSAGE_MAX, type ChatKind } from "@/lib/schemas/chat";
import {
  SHOP_LOG_ACTIONS,
  SHOP_KINDS,
  SHOP_LOG_KINDS,
  SHOP_MERCHANT_NAME_MAX,
  SHOP_PRICE_TEXT_MAX,
  SHOP_SIZES,
  SHOP_STOCK_MAX,
  type ShopKind,
  type ShopLogAction,
  type ShopLogKind,
  type ShopSize,
} from "@/lib/schemas/shop";
import { CATALOG_STATUSES, type CatalogStatus } from "@/lib/schemas/ready-campaign";
import { LOCALES, type Locale } from "@/lib/schemas/preferences";
import { TRANSLATED_LOCALES } from "@/lib/i18n/locales";

// `column IN ('a', 'b')` for a CHECK constraint, from a Zod enum's values, so
// the database takes exactly what the schema does. The values are written as
// literals since a constraint cannot hold bind parameters.
/**
 * The most a row's JSONB data may hold: a hard cap the database keeps,
 * whatever code writes. Far above normal play; field sizes and counts are
 * limited in the app (app_settings.limits). A refusal is a 413 (route-helpers).
 */
const MAX_DATA_BYTES = 4 * 1024 * 1024;
function dataSize(column: AnyPgColumn): SQL {
  return sql`octet_length(${column}::text) <= ${sql.raw(String(MAX_DATA_BYTES))}`;
}

/**
 * The bytes a row's data takes, as the CHECK above counts them, kept by the
 * database in a stored column: an account's data budget (limits.accountMb,
 * lib/api/data-budget.ts) is the sum over its rows, cheap to read.
 */
const dataBytes = (): SQL => sql`octet_length(data::text)`;

function inValues(column: AnyPgColumn, values: readonly string[]): SQL {
  const list = values.map((v) => `'${v.replaceAll("'", "''")}'`).join(", ");
  return sql`${column} IN (${sql.raw(list)})`;
}

// Postgres full-text search vector. Drizzle has no native tsvector type, so we
// declare a minimal custom type; the actual value is always computed by the DB
// (a GENERATED column - see wikiPages.searchVector), never written from JS.
const tsvector = customType<{ data: string }>({
  dataType() {
    return "tsvector";
  },
});

// ─── Users (NextAuth-compatible + custom fields) ─────────

export const users = pgTable("users", {
  id: uuid("id").defaultRandom().primaryKey(),
  // The account name from the sign-in (Keycloak's first and last name). Only
  // the account itself sees it; others see displayName.
  name: text("name"),
  // The display name others see (schemas/display-name.ts). Kept in
  // the v1 column "username", where the v1 accounts already had their names.
  displayName: text("username").unique(),
  email: text("email").unique(),
  emailVerified: timestamp("email_verified"),
  image: text("image"),
  passwordHash: text("password_hash"),
  oidcSub: text("oidc_sub").unique(),
  isAdmin: boolean("is_admin").default(false).notNull(),
  // Palette, palette per light/dark mode and language, following the
  // account. Read through
  // UserPreferencesSchema (src/lib/schemas/preferences.ts), written by an
  // atomic merge (updateUserPreferences).
  preferences: jsonb("preferences").notNull().default({}).$type<Record<string, unknown>>(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  deletedAt: timestamp("deleted_at"),
}, (t) => [
  index("idx_users_email").on(t.email),
  index("idx_users_oidc_sub").on(t.oidcSub),
  // Unique whatever the case: "Mira" and "mira" are one name.
  uniqueIndex("idx_users_display_name_lower").on(sql`lower(${t.displayName})`),
  check(
    "users_display_name_shape",
    sql`${t.displayName} IS NULL OR (char_length(${t.displayName}) BETWEEN ${sql.raw(String(DISPLAY_NAME_MIN))} AND ${sql.raw(String(DISPLAY_NAME_MAX))} AND strpos(${t.displayName}, '@') = 0)`,
  ),
]);

// ─── NextAuth Tables ─────────────────────────────────────

export const accounts = pgTable("accounts", {
  userId: uuid("userId").notNull().references(() => users.id, { onDelete: "cascade" }),
  type: text("type").notNull(),
  provider: text("provider").notNull(),
  providerAccountId: text("providerAccountId").notNull(),
  refresh_token: text("refresh_token"),
  access_token: text("access_token"),
  expires_at: integer("expires_at"),
  token_type: text("token_type"),
  scope: text("scope"),
  id_token: text("id_token"),
  session_state: text("session_state"),
}, (t) => [
  primaryKey({ columns: [t.provider, t.providerAccountId] }),
  // Account anonymisation and the cascade from users look rows up by user.
  index("idx_accounts_user_id").on(t.userId),
]);

export const authSessions = pgTable("auth_sessions", {
  sessionToken: text("sessionToken").primaryKey(),
  userId: uuid("userId").notNull().references(() => users.id, { onDelete: "cascade" }),
  expires: timestamp("expires", { mode: "date" }).notNull(),
}, (t) => [
  index("idx_auth_sessions_user_id").on(t.userId),
]);

export const verificationTokens = pgTable("verification_tokens", {
  identifier: text("identifier").notNull(),
  token: text("token").notNull(),
  expires: timestamp("expires", { mode: "date" }).notNull(),
}, (t) => [
  primaryKey({ columns: [t.identifier, t.token] }),
]);

// ─── Custom Auth Tables ──────────────────────────────────

export const loginHistory = pgTable("login_history", {
  id: serial("id").primaryKey(),
  userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
  ipAddress: varchar("ip_address", { length: 45 }),
  userAgent: text("user_agent"),
  // Read from the User-Agent at sign-in: browser, system, kind of device,
  // and which client signed in ("web"). Kept 30 days, like the rest of the row.
  browser: varchar("browser", { length: 40 }),
  os: varchar("os", { length: 40 }),
  device: varchar("device", { length: 16 }),
  client: varchar("client", { length: 16 }),
  success: boolean("success").default(true).notNull(),
  method: varchar("method", { length: 20 }).default("oidc"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (t) => [
  index("idx_login_history_user_id").on(t.userId),
  index("idx_login_history_created").on(t.createdAt),
]);

// ─── Campaigns ───────────────────────────────────────────

export const campaigns = pgTable("campaigns", {
  id: serial("id").primaryKey(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  description: text("description"),
  shareCode: varchar("share_code", { length: 8 }).unique(),
  // The DM's shop: the size open now, null while it is closed.
  shopSize: text("shop_size").$type<ShopSize>(),
  // The shop's visit: one more for each opening, change of size and new roll
  // of the stock. A haggle counts for one visit. The merchant of a catalog
  // shop's visit (an id of rules.shop.merchants) and the DM's own name for
  // the merchant during it (null: the list's name).
  shopVisit: integer("shop_visit").default(0).notNull(),
  shopMerchantId: text("shop_merchant_id"),
  shopMerchantName: text("shop_merchant_name"),
  // The campaign chat: paused by the DM, hidden from the players until the DM turns it back on.
  chatPaused: boolean("chat_paused").default(false).notNull(),
  // A campaign in the catalog of ready campaigns, Publicerade kampanjer:
  // draft or published, and the language it is written in. Null for an
  // ordinary campaign. A catalog campaign is never shared, played or opened
  // to players; users import copies of the published ones.
  catalogStatus: text("catalog_status").$type<CatalogStatus>(),
  catalogLang: text("catalog_lang").$type<Locale>(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
  deletedAt: timestamp("deleted_at"),
}, (t) => [
  index("idx_campaigns_user_id").on(t.userId),
  index("idx_campaigns_catalog_status").on(t.catalogStatus).where(sql`${t.catalogStatus} IS NOT NULL`),
  check("campaigns_catalog_status_check", inValues(t.catalogStatus, CATALOG_STATUSES)),
  check("campaigns_catalog_lang_check", inValues(t.catalogLang, LOCALES)),
  check("campaigns_catalog_lang_set", sql`(${t.catalogStatus} IS NULL) = (${t.catalogLang} IS NULL)`),
  check("campaigns_catalog_no_share_code", sql`${t.catalogStatus} IS NULL OR ${t.shareCode} IS NULL`),
  check("campaigns_shop_size_check", inValues(t.shopSize, SHOP_SIZES)),
  check("campaigns_shop_merchant_id_size", sql`char_length(${t.shopMerchantId}) <= 100`),
  check("campaigns_shop_merchant_name_size", sql`char_length(${t.shopMerchantName}) <= ${sql.raw(String(SHOP_MERCHANT_NAME_MAX))}`),
]);

// Förråd: DM-författade poster per kampanj (sorterna i STASH_KINDS: föremål,
// utrustning, NPC:er, fiendemallar och platser), skapade i förväg och placerade,
// utdelade, kopierade in i strider eller besökta under sessioner. En rad per post
// (mallen stannar kvar).
export const campaignItems = pgTable("campaign_items", {
  id: serial("id").primaryKey(),
  campaignId: integer("campaign_id").notNull().references(() => campaigns.id, { onDelete: "cascade" }),
  kind: text("kind").notNull().$type<StashKind>(),
  data: jsonb("data").notNull().default({}).$type<Record<string, unknown>>(),
  dataBytes: integer("data_bytes").generatedAlwaysAs(dataBytes()),
  sortOrder: integer("sort_order").default(0).notNull(),
  // The custom shop: DM equipment with a price (as the DM wrote it, parsed
  // like the game data's cost), a stock that each purchase takes one from,
  // and whether the DM ticked it into the shop. Columns, not data: a stash
  // edit or a session save rewrites data whole and must never write an old
  // stock back.
  shopPrice: text("shop_price"),
  shopStock: integer("shop_stock").default(0).notNull(),
  shopIncluded: boolean("shop_included").default(false).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (t) => [
  index("idx_campaign_items_campaign_id").on(t.campaignId),
  // A place name means one place in a campaign (trimmed, in any case), so a
  // link by name always finds one place (PLACE_NAME_INDEX).
  uniqueIndex(PLACE_NAME_INDEX)
    .on(t.campaignId, sql`lower(btrim(${t.data} ->> 'name'))`)
    .where(sql`${t.kind} = 'place'`),
  check("campaign_items_kind_check", inValues(t.kind, STASH_KINDS)),
  check("campaign_items_data_size", dataSize(t.data)),
  check("campaign_items_shop_stock_check", sql`${t.shopStock} BETWEEN 0 AND ${sql.raw(String(SHOP_STOCK_MAX))}`),
  check("campaign_items_shop_price_size", sql`${t.shopPrice} IS NULL OR char_length(${t.shopPrice}) <= ${sql.raw(String(SHOP_PRICE_TEXT_MAX))}`),
  check("campaign_items_shop_included_check", sql`NOT ${t.shopIncluded} OR (${t.shopPrice} IS NOT NULL AND ${t.kind} = 'equipment')`),
]);

export const campaignPlayers = pgTable("campaign_players", {
  id: serial("id").primaryKey(),
  campaignId: integer("campaign_id").notNull().references(() => campaigns.id, { onDelete: "cascade" }),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  joinedAt: timestamp("joined_at").defaultNow().notNull(),
}, (t) => [
  uniqueIndex("idx_campaign_players_unique").on(t.campaignId, t.userId),
  index("idx_campaign_players_campaign_id").on(t.campaignId),
  index("idx_campaign_players_user_id").on(t.userId),
]);

// A player the DM removed from a campaign. They cannot join it again with
// the share code until the DM lifts the exclusion.
export const campaignBans = pgTable("campaign_bans", {
  campaignId: integer("campaign_id").notNull().references(() => campaigns.id, { onDelete: "cascade" }),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  bannedAt: timestamp("banned_at").defaultNow().notNull(),
}, (t) => [
  primaryKey({ columns: [t.campaignId, t.userId] }),
  index("idx_campaign_bans_user_id").on(t.userId),
]);

// An open offer to hand a campaign over to one of its members.
// One per campaign. The offer hangs on the member's row in campaign_players,
// so it goes by itself when the member leaves or is removed. Accepting it
// moves the campaign to the member (queries/campaign-transfer.ts).
export const campaignTransfers = pgTable("campaign_transfers", {
  campaignId: integer("campaign_id").primaryKey().references(() => campaigns.id, { onDelete: "cascade" }),
  userId: uuid("user_id").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (t) => [
  foreignKey({
    name: "campaign_transfers_member_fk",
    columns: [t.campaignId, t.userId],
    foreignColumns: [campaignPlayers.campaignId, campaignPlayers.userId],
  }).onDelete("cascade"),
  index("idx_campaign_transfers_user_id").on(t.userId),
]);

// ─── Characters ──────────────────────────────────────────

export const characters = pgTable("characters", {
  id: serial("id").primaryKey(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  campaignId: integer("campaign_id").references(() => campaigns.id, { onDelete: "set null" }),
  name: text("name").notNull(),
  data: jsonb("data").notNull().$type<Record<string, unknown>>(),
  dataBytes: integer("data_bytes").generatedAlwaysAs(dataBytes()),
  xp: integer("xp").default(0).notNull(),
  xpSpent: integer("xp_spent").default(0).notNull(),
  raceClassLocked: boolean("race_class_locked").default(false).notNull(),
  attributesLocked: boolean("attributes_locked").default(false).notNull(),
  abilitiesLocked: boolean("abilities_locked").default(false).notNull(),
  // The locks were set in a campaign: they stay when the character leaves,
  // and only a DM unlocks them. Locks the player set outside a campaign do not.
  locksDmHeld: boolean("locks_dm_held").default(false).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
  deletedAt: timestamp("deleted_at"),
}, (t) => [
  index("idx_characters_user_id").on(t.userId),
  index("idx_characters_campaign_id").on(t.campaignId),
  // Live characters in one campaign never share a name, case and spaces aside
  // (see queries/character-names.ts).
  uniqueIndex("idx_characters_campaign_name_live")
    .on(t.campaignId, sql`lower(btrim(${t.name}))`)
    .where(sql`${t.deletedAt} IS NULL AND ${t.campaignId} IS NOT NULL`),
  check("characters_data_size", dataSize(t.data)),
  // Spent XP is never negative and never more than the XP given: spendXp
  // charges only what is left, dmGiveXp keeps xp at or above xp_spent, and
  // dmResetXp sets both to 0.
  check("characters_xp_check", sql`${t.xpSpent} >= 0 AND ${t.xp} >= ${t.xpSpent}`),
]);

// Every roll of a theft between characters of a campaign: the DM's
// log, and the target's "someone tried" (a failed roll the target's owner
// has not marked as read: target_seen_at is null). The rolls are kept as
// rolled; the DC is never shown to the thief. Characters are only trashed,
// so the names stay readable.
export const campaignThefts = pgTable("campaign_thefts", {
  id: serial("id").primaryKey(),
  campaignId: integer("campaign_id").notNull().references(() => campaigns.id, { onDelete: "cascade" }),
  thiefId: integer("thief_id").notNull().references(() => characters.id, { onDelete: "cascade" }),
  targetId: integer("target_id").notNull().references(() => characters.id, { onDelete: "cascade" }),
  step: text("step").notNull().$type<StealStep>(),
  // The thing taken or tried for (step take), as the thief saw its name.
  itemName: text("item_name"),
  natural: integer("natural").notNull(),
  skill: integer("skill").notNull(),
  bonus: integer("bonus").notNull(),
  total: integer("total").notNull(),
  dc: integer("dc").notNull(),
  success: boolean("success").notNull(),
  // A successful take whose thing could not be carried (the thief's account
  // is at its data budget): the try is spent and nothing moved.
  carried: boolean("carried").default(true).notNull(),
  targetSeenAt: timestamp("target_seen_at"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (t) => [
  index("idx_campaign_thefts_campaign").on(t.campaignId, t.createdAt),
  index("idx_campaign_thefts_thief").on(t.thiefId),
  index("idx_campaign_thefts_target_unseen").on(t.targetId).where(sql`${t.targetSeenAt} IS NULL AND NOT ${t.success}`),
  check("campaign_thefts_step_check", inValues(t.step, STEAL_STEPS)),
  check("campaign_thefts_item_name_size", sql`char_length(${t.itemName}) <= 200`),
]);

// The DM's shop log: each purchase, repair and sale, with what it cost in
// copper (the smallest coin), for the campaign's DM.
export const campaignShopLog = pgTable("campaign_shop_log", {
  id: serial("id").primaryKey(),
  campaignId: integer("campaign_id").notNull().references(() => campaigns.id, { onDelete: "cascade" }),
  characterId: integer("character_id").notNull().references(() => characters.id, { onDelete: "cascade" }),
  action: text("action").notNull().$type<ShopLogAction>(),
  // What sort of thing it was: the page names a potion (item_name holds its
  // id) in the reader's language. 'equipment' is the DM's own equipment.
  kind: text("kind").notNull().$type<ShopLogKind>(),
  itemName: text("item_name").notNull(),
  quantity: integer("quantity").notNull(),
  price: bigint("price", { mode: "number" }).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (t) => [
  index("idx_campaign_shop_log_campaign").on(t.campaignId, t.createdAt),
  index("idx_campaign_shop_log_character").on(t.characterId),
  check("campaign_shop_log_action_check", inValues(t.action, SHOP_LOG_ACTIONS)),
  check("campaign_shop_log_kind_check", inValues(t.kind, SHOP_LOG_KINDS)),
  check("campaign_shop_log_item_name_size", sql`char_length(${t.itemName}) <= 200`),
  check("campaign_shop_log_quantity_check", sql`${t.quantity} > 0`),
  check("campaign_shop_log_price_check", sql`${t.price} >= 0`),
]);

// The stock of an open catalog shop (small, medium or large) for its visit:
// what the server rolled when the DM opened it, with the price in copper of
// this visit (the day's find included) and how many are left; a purchase
// takes from `stock`. list_base is the catalog's price when it was rolled,
// for the page's arrow. Rolled again (all rows replaced) with each new
// visit, removed when the shop closes or becomes the custom shop.
export const campaignShopStock = pgTable("campaign_shop_stock", {
  id: serial("id").primaryKey(),
  campaignId: integer("campaign_id").notNull().references(() => campaigns.id, { onDelete: "cascade" }),
  visit: integer("visit").notNull(),
  kind: text("kind").notNull().$type<ShopKind>(),
  // The catalog's name; a potion's id.
  name: text("name").notNull(),
  // An armor piece's body part (two pieces may share a name); empty for the rest.
  itemGroup: text("item_group").default("").notNull(),
  listBase: bigint("list_base", { mode: "number" }).notNull(),
  base: bigint("base", { mode: "number" }).notNull(),
  stock: integer("stock").notNull(),
  deal: boolean("deal").default(false).notNull(),
  sortOrder: integer("sort_order").default(0).notNull(),
}, (t) => [
  index("idx_campaign_shop_stock_campaign").on(t.campaignId),
  unique("campaign_shop_stock_item_unique").on(t.campaignId, t.kind, t.itemGroup, t.name),
  check("campaign_shop_stock_kind_check", inValues(t.kind, SHOP_KINDS)),
  check("campaign_shop_stock_name_size", sql`char_length(${t.name}) <= 200`),
  check("campaign_shop_stock_item_group_size", sql`char_length(${t.itemGroup}) <= 100`),
  check("campaign_shop_stock_list_base_check", sql`${t.listBase} >= 0`),
  check("campaign_shop_stock_base_check", sql`${t.base} >= 1`),
  check("campaign_shop_stock_stock_check", sql`${t.stock} BETWEEN 0 AND ${sql.raw(String(SHOP_STOCK_MAX))}`),
]);

// A character's haggle in one visit of the campaign's shop: the roll as
// rolled (the DC is never shown to the player) and the percent it puts on
// the visit's purchases (negative is cheaper). One per character and visit.
export const campaignShopHaggles = pgTable("campaign_shop_haggles", {
  id: serial("id").primaryKey(),
  campaignId: integer("campaign_id").notNull().references(() => campaigns.id, { onDelete: "cascade" }),
  characterId: integer("character_id").notNull().references(() => characters.id, { onDelete: "cascade" }),
  visit: integer("visit").notNull(),
  natural: integer("natural").notNull(),
  skill: integer("skill").notNull(),
  bonus: integer("bonus").notNull(),
  total: integer("total").notNull(),
  dc: integer("dc").notNull(),
  success: boolean("success").notNull(),
  percent: integer("percent").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (t) => [
  unique("campaign_shop_haggles_once").on(t.campaignId, t.characterId, t.visit),
  index("idx_campaign_shop_haggles_character").on(t.characterId),
]);

// ─── Campaign chat ───────────────────────────────────────
// Text between the people of a campaign (schemas/chat.ts). A conversation is
// the campaign's group (one per campaign) or two people (one per pair, the
// lower id first), made when its first message is sent. Who may read it is
// decided when it is read: the group by the campaign's members now, a direct
// one by its two people while both are members. The live stream learns of a
// message from the trigger aedelore_notify_chat (its own channel, never the
// table versions, which every follower gets).

export const chatConversations = pgTable("chat_conversations", {
  id: serial("id").primaryKey(),
  campaignId: integer("campaign_id").notNull().references(() => campaigns.id, { onDelete: "cascade" }),
  kind: text("kind").notNull().$type<ChatKind>(),
  userLow: uuid("user_low").references(() => users.id, { onDelete: "cascade" }),
  userHigh: uuid("user_high").references(() => users.id, { onDelete: "cascade" }),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (t) => [
  uniqueIndex("idx_chat_conversations_direct").on(t.campaignId, t.userLow, t.userHigh).where(sql`${t.kind} = 'direct'`),
  uniqueIndex("idx_chat_conversations_group").on(t.campaignId).where(sql`${t.kind} = 'group'`),
  index("idx_chat_conversations_user_low").on(t.userLow),
  index("idx_chat_conversations_user_high").on(t.userHigh),
  check("chat_conversations_kind_check", inValues(t.kind, CHAT_KINDS)),
  check(
    "chat_conversations_people_check",
    sql`(${t.kind} = 'group' AND ${t.userLow} IS NULL AND ${t.userHigh} IS NULL) OR (${t.kind} = 'direct' AND ${t.userLow} IS NOT NULL AND ${t.userHigh} IS NOT NULL AND ${t.userLow} < ${t.userHigh})`,
  ),
]);

// A removed message keeps its row with deleted_at set, and the API never
// gives its text again; the text is deleted for good after limits.trashDays
// (purgeTrash). client_id is the page's own id for a send, so a retry finds
// the message it already made instead of making another.
export const chatMessages = pgTable("chat_messages", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  conversationId: integer("conversation_id").notNull().references(() => chatConversations.id, { onDelete: "cascade" }),
  senderId: uuid("sender_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  body: text("body").notNull(),
  clientId: uuid("client_id").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  deletedAt: timestamp("deleted_at"),
}, (t) => [
  index("idx_chat_messages_conversation").on(t.conversationId, t.id),
  index("idx_chat_messages_sender").on(t.senderId, t.createdAt),
  index("idx_chat_messages_deleted").on(t.deletedAt).where(sql`${t.deletedAt} IS NOT NULL`),
  unique("chat_messages_client_unique").on(t.conversationId, t.senderId, t.clientId),
  check("chat_messages_body_size", sql`char_length(${t.body}) BETWEEN 1 AND ${sql.raw(String(CHAT_MESSAGE_MAX))}`),
]);

// How far each person has read a conversation: unread is what came after.
export const chatReads = pgTable("chat_reads", {
  conversationId: integer("conversation_id").notNull().references(() => chatConversations.id, { onDelete: "cascade" }),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  lastReadId: bigint("last_read_id", { mode: "number" }).notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (t) => [
  primaryKey({ columns: [t.conversationId, t.userId] }),
  index("idx_chat_reads_user").on(t.userId),
]);

// A person one account does not want to hear from, in every campaign: the
// blocked person cannot write to the blocker directly, and the blocker does
// not see the blocked person's messages, the group's included.
export const chatBlocks = pgTable("chat_blocks", {
  blockerId: uuid("blocker_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  blockedId: uuid("blocked_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (t) => [
  primaryKey({ columns: [t.blockerId, t.blockedId] }),
  index("idx_chat_blocks_blocked").on(t.blockedId),
  check("chat_blocks_not_self", sql`${t.blockerId} <> ${t.blockedId}`),
]);

// ─── Game Sessions ───────────────────────────────────────

export const gameSessions = pgTable("game_sessions", {
  id: serial("id").primaryKey(),
  campaignId: integer("campaign_id").notNull().references(() => campaigns.id, { onDelete: "cascade" }),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  sessionNumber: integer("session_number").notNull(),
  title: text("title").default(""),
  date: text("date"),
  location: text("location"),
  gameLocation: text("game_location"),
  status: text("status").default("active").notNull().$type<SessionStatus>(),
  // Whether the DM has started the session (sessionState in schemas/session.ts):
  // players never see one that is not started or locked. A session the web
  // creates starts as false; the default true is what the MCP and code from
  // before the column get.
  started: boolean("started").default(true).notNull(),
  data: jsonb("data").notNull().$type<Record<string, unknown>>(),
  dataBytes: integer("data_bytes").generatedAlwaysAs(dataBytes()),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
  deletedAt: timestamp("deleted_at"),
}, (t) => [
  index("idx_game_sessions_campaign_id").on(t.campaignId),
  index("idx_game_sessions_user_id").on(t.userId),
  // Session numbers are unique per campaign among live sessions; trashed ones
  // are renumbered on restore (see restoreSession).
  uniqueIndex("idx_game_sessions_campaign_number_live")
    .on(t.campaignId, t.sessionNumber)
    .where(sql`${t.deletedAt} IS NULL`),
  check("game_sessions_status_check", inValues(t.status, SESSION_STATUSES)),
  check("game_sessions_data_size", dataSize(t.data)),
  // Numbers start at 1 (createSession and restoreSession take the highest + 1).
  check("game_sessions_session_number_check", sql`${t.sessionNumber} > 0`),
]);

// ─── Wiki ────────────────────────────────────────────────

export const wikiBooks = pgTable("wiki_books", {
  id: serial("id").primaryKey(),
  // Unique among live books only: a book in the trash keeps its slug
  // without blocking a new one; restoring it then says the slug is taken.
  slug: text("slug").notNull(),
  title: text("title").notNull(),
  description: text("description"),
  // The Swedish version (wiki_books_sv_check): it exists when title_sv is set,
  // and a Swedish description needs a Swedish title.
  titleSv: text("title_sv"),
  descriptionSv: text("description_sv"),
  coverImage: text("cover_image"),
  authorNote: text("author_note"),
  // Written for the game master: the wiki shows a spoiler notice before the
  // book's pages, and its search lists their titles only.
  gmOnly: boolean("gm_only").default(false).notNull(),
  // The book lists the published ready campaigns (title, short description,
  // language) above its pages; a click goes through sign-in.
  listsReadyCampaigns: boolean("lists_ready_campaigns").default(false).notNull(),
  sortOrder: integer("sort_order").default(0).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
  deletedAt: timestamp("deleted_at"),
}, (t) => [
  index("idx_wiki_books_deleted").on(t.deletedAt),
  uniqueIndex("idx_wiki_books_slug_live").on(t.slug).where(sql`${t.deletedAt} IS NULL`),
  check("wiki_books_sv_check", sql`${t.descriptionSv} IS NULL OR ${t.titleSv} IS NOT NULL`),
]);

export const wikiChapters = pgTable("wiki_chapters", {
  id: serial("id").primaryKey(),
  bookId: integer("book_id").notNull().references(() => wikiBooks.id, { onDelete: "cascade" }),
  slug: text("slug").notNull(),
  title: text("title").notNull(),
  description: text("description"),
  // The Swedish version, as for books (wiki_chapters_sv_check).
  titleSv: text("title_sv"),
  descriptionSv: text("description_sv"),
  authorNote: text("author_note"),
  sortOrder: integer("sort_order").default(0).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
  deletedAt: timestamp("deleted_at"),
}, (t) => [
  uniqueIndex("idx_wiki_chapters_book_slug").on(t.bookId, t.slug).where(sql`${t.deletedAt} IS NULL`),
  index("idx_wiki_chapters_book").on(t.bookId),
  index("idx_wiki_chapters_deleted").on(t.deletedAt),
  check("wiki_chapters_sv_check", sql`${t.descriptionSv} IS NULL OR ${t.titleSv} IS NOT NULL`),
]);

export const wikiPages = pgTable("wiki_pages", {
  id: serial("id").primaryKey(),
  bookId: integer("book_id").notNull().references(() => wikiBooks.id, { onDelete: "cascade" }),
  chapterId: integer("chapter_id").references(() => wikiChapters.id, { onDelete: "set null" }),
  slug: text("slug").notNull(),
  title: text("title").notNull(),
  content: text("content"),
  summary: text("summary"),
  // The Swedish version of the page, shown whole to a reader in Swedish
  // (lib/wiki/localize.ts). It exists when title_sv is set; title_sv and
  // content_sv come together, and a Swedish summary needs a Swedish title
  // (wiki_pages_sv_check). The author note has no Swedish twin: it is private.
  titleSv: text("title_sv"),
  summarySv: text("summary_sv"),
  contentSv: text("content_sv"),
  authorNote: text("author_note"),
  tags: text("tags").array(),
  sortOrder: integer("sort_order").default(0).notNull(),
  viewCount: integer("view_count").default(0).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
  deletedAt: timestamp("deleted_at"),
  // Full-text search vector, computed by the DB from title (weight A), summary
  // (B) and de-HTML'd content (C). A GENERATED column replaces the old
  // BEFORE-trigger (wiki_pages_search_trigger): it can never drift, is created
  // by the migrations on fresh installs (`drizzle-kit push` cannot
  // create it, the function lives in drizzle/0006), and needs no
  // trigger to maintain. `searchPages` (queries/wiki.ts) reads it directly.
  searchVector: tsvector("search_vector").generatedAlwaysAs(
    // GM spoiler blocks (class="spoiler", see lib/wiki/spoilers.ts) are
    // left out, or a player could find a page by a word only the GM sees.
    // public.wiki_strip_spoilers (a SQL function, drizzle/0006) cuts each block
    // out whole, the elements nested in it included, and an unclosed block to
    // the end. A regex alone ended a block at its first inner </div>.
    sql`setweight(to_tsvector('english', coalesce(title, '')), 'A') || setweight(to_tsvector('english', coalesce(summary, '')), 'B') || setweight(to_tsvector('english', coalesce(regexp_replace(public.wiki_strip_spoilers(content), '<[^>]+>', ' ', 'g'), '')), 'C')`,
  ),
  // The same vector over the Swedish version, with the Swedish stemmer. The
  // spoiler rule applies here too. wiki_strip_spoilers is STRICT, so a page
  // without a Swedish version gives an empty vector through the coalesce.
  // The search matches either vector (searchPageRows).
  searchVectorSv: tsvector("search_vector_sv").generatedAlwaysAs(
    sql`setweight(to_tsvector('swedish', coalesce(title_sv, '')), 'A') || setweight(to_tsvector('swedish', coalesce(summary_sv, '')), 'B') || setweight(to_tsvector('swedish', coalesce(regexp_replace(public.wiki_strip_spoilers(content_sv), '<[^>]+>', ' ', 'g'), '')), 'C')`,
  ),
}, (t) => [
  uniqueIndex("idx_wiki_pages_book_slug").on(t.bookId, t.slug).where(sql`${t.deletedAt} IS NULL`),
  index("idx_wiki_pages_book").on(t.bookId),
  index("idx_wiki_pages_chapter").on(t.chapterId),
  index("idx_wiki_pages_deleted").on(t.deletedAt),
  index("idx_wiki_pages_search").using("gin", t.searchVector),
  index("idx_wiki_pages_search_sv").using("gin", t.searchVectorSv),
  check(
    "wiki_pages_sv_check",
    sql`(${t.titleSv} IS NULL) = (${t.contentSv} IS NULL) AND (${t.summarySv} IS NULL OR ${t.titleSv} IS NOT NULL)`,
  ),
  // The target of wiki_page_aliases' foreign key, which holds the alias to
  // its page's own book (id alone is already unique).
  unique("wiki_pages_id_book_id_unique").on(t.id, t.bookId),
]);

// The text search configuration of a row's language, for the generated vector
// below: a generated column takes no parameter and no lookup, so the languages
// that may come are listed here from the start (a new one then only widens the
// CHECK on locale). LOCALE_INFO's searchConfig is what the search itself asks
// with; wiki-translations.db.test.ts holds the two equal.
const TRANSLATION_CONFIG = sql.raw(
  `CASE locale ${Object.entries({
    es: "spanish",
    de: "german",
    fr: "french",
    it: "italian",
    pt: "portuguese",
    nl: "dutch",
    da: "danish",
    no: "norwegian",
    fi: "finnish",
  })
    .map(([locale, config]) => `WHEN '${locale}' THEN 'pg_catalog.${config}'::regconfig`)
    .join(" ")} ELSE 'pg_catalog.simple'::regconfig END`,
);

// A book, chapter or page in a further language: one row per thing and
// language (Swedish has its own columns, English is the row itself). `kind`
// says which of the three foreign keys is set. A row is a whole version: a
// page's has its text, a book's or chapter's its description when the English
// has one (the import checks that). The thing's own row decides everything
// else (trash, order, gm_only), so a row here is only ever read through it.
export const wikiTranslations = pgTable("wiki_translations", {
  id: serial("id").primaryKey(),
  kind: text("kind").notNull().$type<WikiTranslationKind>(),
  bookId: integer("book_id").references(() => wikiBooks.id, { onDelete: "cascade" }),
  chapterId: integer("chapter_id").references(() => wikiChapters.id, { onDelete: "cascade" }),
  pageId: integer("page_id").references(() => wikiPages.id, { onDelete: "cascade" }),
  locale: text("locale").notNull().$type<Locale>(),
  title: text("title").notNull(),
  description: text("description"),
  // Derived from content (lib/wiki/summary.mjs), as a page's own summary is.
  summary: text("summary"),
  content: text("content"),
  // The English it was made from (wikiSourceHash): another hash now means the
  // English has changed since, which the import reports.
  sourceHash: text("source_hash").notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
  // As wikiPages.searchVector, with the row's language; spoiler blocks stay
  // out of it here too.
  searchVector: tsvector("search_vector").generatedAlwaysAs(
    sql`setweight(to_tsvector(${TRANSLATION_CONFIG}, coalesce(title, '')), 'A') || setweight(to_tsvector(${TRANSLATION_CONFIG}, coalesce(summary, '')), 'B') || setweight(to_tsvector(${TRANSLATION_CONFIG}, coalesce(regexp_replace(public.wiki_strip_spoilers(content), '<[^>]+>', ' ', 'g'), '')), 'C')`,
  ),
}, (t) => [
  unique("wiki_translations_book_locale_unique").on(t.bookId, t.locale),
  unique("wiki_translations_chapter_locale_unique").on(t.chapterId, t.locale),
  unique("wiki_translations_page_locale_unique").on(t.pageId, t.locale),
  index("idx_wiki_translations_search").using("gin", t.searchVector),
  check("wiki_translations_kind_check", inValues(t.kind, WIKI_TRANSLATION_KINDS)),
  check("wiki_translations_locale_check", inValues(t.locale, TRANSLATED_LOCALES)),
  check(
    "wiki_translations_target_check",
    sql`(${t.kind} = 'book') = (${t.bookId} IS NOT NULL) AND (${t.kind} = 'chapter') = (${t.chapterId} IS NOT NULL) AND (${t.kind} = 'page') = (${t.pageId} IS NOT NULL)`,
  ),
  check(
    "wiki_translations_fields_check",
    sql`(${t.kind} = 'page') = (${t.content} IS NOT NULL) AND (${t.kind} = 'page' OR ${t.summary} IS NULL) AND (${t.kind} <> 'page' OR ${t.description} IS NULL)`,
  ),
]);

// Another address of a wiki page: an old slug (a page that changed its slug
// keeps the old one here) or its Swedish name (an ASCII slug, å/ä as a and ö
// as o). /wiki/<book>/<alias> answers with a permanent redirect to the page as
// it is now. The alias points at the page's id, never at a slug, so
// several changes in a row never make a chain. The foreign key on
// (page_id, book_id) keeps the alias in its page's book. A live page with the
// same slug always wins: an alias is only looked up when no page has it. A
// page or book in the trash takes its aliases with it (404 like the page).
export const wikiPageAliases = pgTable("wiki_page_aliases", {
  id: serial("id").primaryKey(),
  bookId: integer("book_id").notNull().references(() => wikiBooks.id, { onDelete: "cascade" }),
  slug: text("slug").notNull(),
  pageId: integer("page_id").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (t) => [
  uniqueIndex("idx_wiki_page_aliases_book_slug").on(t.bookId, t.slug),
  index("idx_wiki_page_aliases_page").on(t.pageId, t.bookId),
  foreignKey({
    name: "wiki_page_aliases_page_fk",
    columns: [t.pageId, t.bookId],
    foreignColumns: [wikiPages.id, wikiPages.bookId],
  }).onDelete("cascade").onUpdate("cascade"),
  check("wiki_page_aliases_slug_check", sql`${t.slug} ~ ${sql.raw(`'${WIKI_SLUG_PATTERN}'`)}`),
]);

// ─── Config-driven game system data (editable in the admin UI) ──
// One row per (system, kind). `data` holds the same JSON shape that
// src/systems/<system>/<kind>.json ships - seeded on first run, then
// editable live in /system-admin. The domain layer reads the active
// system from here (falling back to the bundled JSON when a row is
// missing), so editing races/classes/weapons/... needs no rebuild.
export const systemData = pgTable("system_data", {
  id: serial("id").primaryKey(),
  system: text("system").notNull(),
  // races|classes|religions|weapons|armor|spells|transforms|attributes|theme
  kind: text("kind").notNull(),
  data: jsonb("data").notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (t) => [
  uniqueIndex("idx_system_data_system_kind").on(t.system, t.kind),
  // Size only: a new kind needs no migration, so the kinds are not listed here.
  check("system_data_data_size", dataSize(t.data)),
]);

// The rules data's texts in a further language: one row per kind and
// language, `texts` from the English text to the translated one (which texts
// those are: lib/i18n/game-texts.ts). Swedish sits in the data itself. Found
// by the English text, so a row never goes out of date: a text an admin has
// changed shows in English until the next import-translations.
export const systemDataTranslations = pgTable("system_data_translations", {
  system: text("system").notNull(),
  kind: text("kind").notNull(),
  locale: text("locale").notNull().$type<Locale>(),
  texts: jsonb("texts").notNull().$type<Record<string, string>>(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (t) => [
  primaryKey({ columns: [t.system, t.kind, t.locale] }),
  check("system_data_translations_locale_check", inValues(t.locale, TRANSLATED_LOCALES)),
  check("system_data_translations_texts_check", sql`jsonb_typeof(${t.texts}) = 'object'`),
  check("system_data_translations_texts_size", dataSize(t.texts)),
]);

// Earlier values of the rules data: every save or delete of a system_data row
// keeps the value it replaced here, the newest 50 per (system, kind). Filled
// by the trigger system_data_keep_history (in the migration that made this
// table), never by the app. changed_by is the admin who saved, which setKind
// hands the trigger with set_config('aedelore.changed_by', ..., true) in the
// save's transaction; null for a save without one (a migration, a seed).
// /system-admin lists a kind's rows here and puts one back, which saves it
// like an edit (POST /api/system-admin/[kind]/restore).
export const systemDataHistory = pgTable("system_data_history", {
  id: serial("id").primaryKey(),
  system: text("system").notNull(),
  kind: text("kind").notNull(),
  data: jsonb("data").notNull(),
  // When the replaced value had been saved (its row's updated_at).
  updatedAt: timestamp("updated_at").notNull(),
  changedAt: timestamp("changed_at").defaultNow().notNull(),
  changedBy: uuid("changed_by").references(() => users.id, { onDelete: "set null" }),
}, (t) => [
  index("idx_system_data_history_system_kind").on(t.system, t.kind, t.id),
]);

// ─── Instance settings (app-wide, admin-editable) ──────────
// Singleton row (id = 1). `data` holds { registrationOpen, credentialsEnabled,
// analyticsId }. Moved out of env so a new instance is configured in the browser
// (SSoT = DB). Secrets stay in env; these are non-secret operational toggles.
export const appSettings = pgTable("app_settings", {
  id: integer("id").primaryKey().default(1),
  data: jsonb("data").notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

// ─── UI text overrides (admin-editable, per-locale) ────────
// Singleton row (id = 1). `data` holds { sv: {key: text}, en: {key: text} }:
// per-key overrides layered OVER the code translation dictionaries. Lets an
// operator re-word specific UI strings from the browser without a rebuild. The
// code dictionaries stay authoritative (fallback + key typing); DB overrides
// values only. SSoT: the override value, when present, is the single source.
export const uiText = pgTable("ui_text", {
  id: integer("id").primaryKey().default(1),
  data: jsonb("data").notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

// ─── Book downloads ──────────────────────────────────────
// How many times the landing page's book was downloaded, one row per day (UTC).
// Only the number; nothing about who downloaded it.
export const bookDownloads = pgTable("book_downloads", {
  day: date("day").primaryKey(),
  count: integer("count").notNull().default(0),
  /** How many of them were the Swedish book. Kept beside `counts` so the previous code version and old days read right. */
  countSv: integer("count_sv").notNull().default(0),
  /** How many of them were each language's book, by locale ({"en": 3, "es": 1}); empty for the days before it was counted. */
  counts: jsonb("counts").notNull().default({}).$type<Record<string, number>>(),
}, (t) => [
  check("book_downloads_count_check", sql`${t.count} >= 0`),
  check("book_downloads_count_sv_check", sql`${t.countSv} BETWEEN 0 AND ${t.count}`),
  check("book_downloads_counts_check", sql`jsonb_typeof(${t.counts}) = 'object'`),
]);

// ─── Error Logging ───────────────────────────────────────

export const frontendErrors = pgTable("frontend_errors", {
  id: serial("id").primaryKey(),
  userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
  errorType: varchar("error_type", { length: 50 }),
  message: text("message"),
  stack: text("stack"),
  url: text("url"),
  userAgent: text("user_agent"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (t) => [
  index("idx_frontend_errors_created").on(t.createdAt),
]);
