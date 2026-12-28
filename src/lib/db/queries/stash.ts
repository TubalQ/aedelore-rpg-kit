import { DM_COPY_SUFFIX } from "@/lib/stash/holdings";
import { dmArmorCopy, dmItemsWithWornHp, dmShieldCopy, dmWeaponCopy } from "@/lib/character/dm-equipment";
import { z } from "zod";
import { and, eq, inArray, isNotNull, isNull, ne, or, sql } from "drizzle-orm";
import { db } from "@/lib/db/client";
import { campaignItems, campaigns, characters, gameSessions } from "@/lib/db/schema";
import {
  DmEquipmentSchema,
  QuestItemSchema,
  type CharacterData,
  type DmEquipment,
} from "@/lib/schemas/character";
import {
  SessionEquipmentSchema,
  SessionItemSchema,
  SessionNpcSchema,
  SessionPlaceSchema,
  SessionDataSchema,
  type SessionData,
  type SessionEquipment,
  type SessionItem,
  type SessionNpc,
  type SessionPlace,
  type CharacterRef,
} from "@/lib/schemas/session";
import {
  STASH_KIND_TABLE,
  isStashKind,
  STASH_SESSION_KEYS,
  StashEquipmentSchema,
  StashNpcSchema,
  StashPlaceSchema,
  StashQuestSchema,
  type StashEntry,
  type StashNpc,
  type StashPlace,
  type StashKind,
  type StashPlacement,
  type StashHolder,
  type StashEnemyUse,
  type StashLink,
  STASH_EQUIPMENT_KEYS,
  STASH_NPC_KEYS,
  NPC_FROM_COPY_KEY,
  PLACE_NAME_INDEX,
  STASH_PLACE_KEYS,
  DEFAULT_PLACEMENT_VISIBILITY,
} from "@/lib/schemas/stash";
import type { ShopDmOffer, ShopDmSource } from "@/lib/schemas/shop";
import { CodedHttpError } from "@/lib/api/http-error";
import { accountDataBytes, assertWithinBudget, campaignOwner } from "@/lib/api/data-budget";
import { assertFieldSizes, assertStashUnderCount } from "@/lib/api/limits";
import { getCampaignRoster } from "@/lib/db/queries/session-characters";
import { linkSharedEntry, withCurrentNames } from "@/lib/session/character-refs";
import { withCurrentHolders } from "@/lib/session/holders";
import { buildScenePlan } from "@/lib/session/scenes";
import { npcNameTaken, syncNpcInSession } from "@/lib/session/npc-links";
import { PLACE_LINKS, heldRef, linkPlaceRefs, syncPlaceInSession, usesPlace, withCurrentPlaceNames, type PlaceEntry } from "@/lib/session/place-refs";

// ---------------------------------------------------------------------------
// The campaign stash (förråd): one row per item or piece of equipment in
// campaign_items. Sessions place stash entries (items/equipment with stashId)
// and characters hold them (questItems/dmEquipment with stashId). The CONTENT
// (name, description, stats) lives only here; placements and holdings keep a
// copy as a fallback, but every read overlays the stash content, so an edit in
// the stash reaches every session and every character at once.
// ---------------------------------------------------------------------------

type Db = typeof db;
type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];
type Conn = Db | Tx;

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const stashIdOf = (v: unknown): number | null => (isRecord(v) && typeof v.stashId === "number" ? v.stashId : null);
const nameOf = (v: unknown): string => (isRecord(v) && typeof v.name === "string" ? v.name.trim() : "");

type StashRow = { id: number; kind: StashKind; data: Record<string, unknown> };
export type StashMap = Map<number, StashRow>;

const isKind = isStashKind;
const norm = (name: string): string => name.trim().toLowerCase();

/** Content fields a session equipment placement takes from its stash entry. */
/** Per-character state kept on a held piece of equipment (not stash content). */
const HOLDER_OWN_KEYS = ["hp", "sessionName"] as const;

export async function verifyDmOwnsCampaign(campaignId: number, userId: string, conn: Conn = db): Promise<boolean> {
  const rows = await conn
    .select({ id: campaigns.id })
    .from(campaigns)
    .where(and(eq(campaigns.id, campaignId), eq(campaigns.userId, userId), isNull(campaigns.deletedAt)));
  return rows.length > 0;
}

export async function getStashMap(campaignId: number, conn: Conn = db): Promise<StashMap> {
  const rows = await conn
    .select({ id: campaignItems.id, kind: campaignItems.kind, data: campaignItems.data })
    .from(campaignItems)
    .where(eq(campaignItems.campaignId, campaignId));
  const map: StashMap = new Map();
  for (const r of rows) if (isKind(r.kind)) map.set(r.id, { id: r.id, kind: r.kind, data: r.data });
  return map;
}

// campaign_items.id is a serial (int4): a larger stored stashId names no entry,
// and Postgres would refuse it as a parameter.
const StashRowIdSchema = z.int32().positive();

// A read of more ids than this takes the whole stash instead, which
// stashPerCampaign bounds, so the query never nears Postgres's limit of
// 65,535 parameters, whatever ids a session's data holds.
const MAX_STASH_IDS_PER_READ = 1000;

/**
 * Only these entries of the campaign's stash, for a read that shows a few of
 * them (the player view). An id of another campaign's entry, or of none, is
 * left out, as getStashMap leaves it out.
 */
export async function getStashEntries(campaignId: number, ids: Iterable<number>, conn: Conn = db): Promise<StashMap> {
  const wanted = [...new Set(ids)].filter((id) => StashRowIdSchema.safeParse(id).success);
  if (wanted.length === 0) return new Map();
  if (wanted.length > MAX_STASH_IDS_PER_READ) return getStashMap(campaignId, conn);
  const rows = await conn
    .select({ id: campaignItems.id, kind: campaignItems.kind, data: campaignItems.data })
    .from(campaignItems)
    .where(and(eq(campaignItems.campaignId, campaignId), inArray(campaignItems.id, wanted)));
  const map: StashMap = new Map();
  for (const r of rows) if (isKind(r.kind)) map.set(r.id, { id: r.id, kind: r.kind, data: r.data });
  return map;
}

/**
 * The campaign's stash places as links see them (id and name), read without
 * the rest of their content: the session list shows a scene's place by it.
 */
export async function getStashPlaceEntries(campaignId: number, conn: Conn = db): Promise<PlaceEntry[]> {
  const rows = await conn
    .select({
      id: campaignItems.id,
      kind: campaignItems.kind,
      data: sql<Record<string, unknown>>`jsonb_build_object('name', ${campaignItems.data}->'name')`,
    })
    .from(campaignItems)
    .where(and(eq(campaignItems.campaignId, campaignId), eq(campaignItems.kind, "place")));
  const map: StashMap = new Map();
  for (const r of rows) if (isKind(r.kind)) map.set(r.id, { id: r.id, kind: r.kind, data: r.data });
  return placeEntries(map);
}

/**
 * Per campaign, only the given entries of its stash (getStashEntries for
 * several campaigns in one read). A campaign's map holds only its own
 * entries, so an id of another campaign's entry is left out there.
 */
export async function getStashEntryMaps(wanted: ReadonlyMap<number, Iterable<number>>): Promise<Map<number, StashMap>> {
  const out = new Map<number, StashMap>();
  const ids = new Set<number>();
  for (const [campaignId, entryIds] of wanted) {
    out.set(campaignId, new Map());
    for (const id of entryIds) if (StashRowIdSchema.safeParse(id).success) ids.add(id);
  }
  if (ids.size === 0) return out;
  if (ids.size > MAX_STASH_IDS_PER_READ) return getStashMaps([...wanted.keys()]);
  const rows = await db
    .select({ id: campaignItems.id, campaignId: campaignItems.campaignId, kind: campaignItems.kind, data: campaignItems.data })
    .from(campaignItems)
    .where(and(inArray(campaignItems.campaignId, [...wanted.keys()]), inArray(campaignItems.id, [...ids])));
  for (const r of rows) if (isKind(r.kind)) out.get(r.campaignId)?.set(r.id, { id: r.id, kind: r.kind, data: r.data });
  return out;
}

/** Stash maps for several campaigns in one query (lists across campaigns). */
export async function getStashMaps(campaignIds: number[]): Promise<Map<number, StashMap>> {
  const out = new Map<number, StashMap>();
  const ids = [...new Set(campaignIds)];
  if (ids.length === 0) return out;
  const rows = await db
    .select({ id: campaignItems.id, campaignId: campaignItems.campaignId, kind: campaignItems.kind, data: campaignItems.data })
    .from(campaignItems)
    .where(inArray(campaignItems.campaignId, ids));
  for (const id of ids) out.set(id, new Map());
  for (const r of rows) if (isKind(r.kind)) out.get(r.campaignId)?.set(r.id, { id: r.id, kind: r.kind, data: r.data });
  return out;
}

// ---------------------------------------------------------------------------
// Reading: overlay stash content on placements and holdings
// ---------------------------------------------------------------------------

function questContent(row: StashRow): { name: string; description: string } | null {
  const parsed = StashQuestSchema.safeParse(row.data);
  return parsed.success ? { name: parsed.data.name, description: parsed.data.description } : null;
}

function equipmentContent(row: StashRow): Record<string, unknown> | null {
  const parsed = StashEquipmentSchema.safeParse(row.data);
  return parsed.success ? parsed.data : null;
}

function npcContent(row: StashRow): StashNpc | null {
  const parsed = StashNpcSchema.safeParse(row.data);
  return parsed.success ? parsed.data : null;
}

function placeContent(row: StashRow): Pick<StashPlace, "name" | "description"> | null {
  const parsed = StashPlaceSchema.safeParse(row.data);
  return parsed.success ? { name: parsed.data.name, description: parsed.data.description } : null;
}

/** The campaign's stash places, as links see them (id and name). */
export function placeEntries(stash: StashMap): PlaceEntry[] {
  const out: PlaceEntry[] = [];
  for (const row of stash.values()) {
    const content = row.kind === "place" ? placeContent(row) : null;
    if (content) out.push({ id: row.id, name: content.name });
  }
  return out;
}

const placeNames = (stash: StashMap): Map<number, string> => new Map(placeEntries(stash).map((p) => [p.id, p.name]));

export function hydrateSessionData(data: SessionData, stash: StashMap): SessionData {
  if (stash.size === 0) return data;
  const npcs = data.npcs.map((n): SessionNpc => {
    // A placement whose name is cleared is being renamed in the editor: it
    // shows what was typed until the new name is saved (linkSessionPatch).
    if (!n.name.trim()) return n;
    const row = n.stashId ? stash.get(n.stashId) : undefined;
    const content = row?.kind === "npc" ? npcContent(row) : null;
    return content ? { ...n, ...content } : n;
  });
  const items = data.items.map((it): SessionItem => {
    const row = it.stashId ? stash.get(it.stashId) : undefined;
    const content = row?.kind === "quest" ? questContent(row) : null;
    return content ? { ...it, ...content } : it;
  });
  const equipment = data.equipment.map((eq): SessionEquipment => {
    const row = eq.stashId ? stash.get(eq.stashId) : undefined;
    const content = row?.kind === "equipment" ? equipmentContent(row) : null;
    if (!content) return eq;
    // Missing optional stash fields fall back to the placement schema defaults.
    const blank = Object.fromEntries(STASH_EQUIPMENT_KEYS.map((k) => [k, undefined]));
    return SessionEquipmentSchema.parse({ ...eq, ...blank, ...content, stashId: eq.stashId });
  });
  const places = data.places.map((p): SessionPlace => {
    // As for NPCs: a visit whose name is cleared is being renamed.
    if (!p.name.trim()) return p;
    const row = p.stashId ? stash.get(p.stashId) : undefined;
    const content = row?.kind === "place" ? placeContent(row) : null;
    return content ? { ...p, ...content } : p;
  });
  // Links to a place with its id show the place's current name.
  return withCurrentPlaceNames({ ...data, npcs, items, equipment, places }, placeNames(stash));
}

/**
 * The stash entries hydrateCharacterData reads for this sheet: its quest
 * items (archived too), DM equipment and equipped copies. A read of only
 * these (getStashEntries) hydrates it as the whole stash would.
 */
export function characterStashIds(data: CharacterData): number[] {
  const ids = [
    ...data.questItems,
    ...data.questItemsArchived,
    ...data.dmEquipment,
    ...data.equippedWeapons,
    ...data.equippedArmor,
    ...(data.equippedShield ? [data.equippedShield] : []),
  ].map((held) => held.stashId);
  return [...new Set(ids.filter((id): id is number => id !== undefined))];
}

type EquippedWeaponCopy = CharacterData["equippedWeapons"][number];
type EquippedArmorCopy = CharacterData["equippedArmor"][number];
type EquippedShieldCopy = NonNullable<CharacterData["equippedShield"]>;

/**
 * A held piece of DM equipment as the sheet shows it: the stash entry's
 * content (its maxHp too) with the holder's own HP and session name. The
 * row's stored copy only when the stash has no such entry.
 */
export function heldDmEquipment(e: DmEquipment, stash: StashMap): DmEquipment {
  const row = e.stashId ? stash.get(e.stashId) : undefined;
  const content = row?.kind === "equipment" ? equipmentContent(row) : null;
  if (!content) return e;
  const own = Object.fromEntries(HOLDER_OWN_KEYS.filter((k) => e[k] !== undefined).map((k) => [k, e[k]]));
  const parsed = DmEquipmentSchema.safeParse({ ...content, ...own, stashId: e.stashId });
  return parsed.success ? parsed.data : e;
}

/**
 * The max HP of the stash's equipment entry `stashId`, as a held copy of it
 * shows it (heldDmEquipment): its maxHp, else its hp. Null when the stash
 * has no such entry, or the entry no HP.
 */
export function stashEquipmentMaxHp(stash: StashMap, stashId: number): number | null {
  const row = stash.get(stashId);
  const content = row?.kind === "equipment" ? equipmentContent(row) : null;
  const parsed = content ? DmEquipmentSchema.safeParse({ ...content, stashId }) : null;
  return parsed?.success ? (parsed.data.maxHp ?? parsed.data.hp ?? null) : null;
}

export function hydrateCharacterData(data: CharacterData, stash: StashMap): CharacterData {
  if (stash.size === 0) return { ...data, dmEquipment: dmItemsWithWornHp(data) };
  const quest = <T extends { stashId?: number; name: string; description: string }>(q: T): T => {
    const row = q.stashId ? stash.get(q.stashId) : undefined;
    const content = row?.kind === "quest" ? questContent(row) : null;
    return content ? { ...q, ...content } : q;
  };
  const dmEquipment = data.dmEquipment.map((e) => heldDmEquipment(e, stash));
  // An equipped copy of DM equipment carries its stash id: it is built
  // again from the item as the stash has it now, so a rename or a changed
  // bonus, damage or AC reaches the copy in the hands too. The holder's own
  // HP and the body part stay.
  const held = (c: { stashId?: number }, type: DmEquipment["type"]): DmEquipment | undefined =>
    c.stashId === undefined ? undefined : dmEquipment.find((e) => e.stashId === c.stashId && e.type === type);
  // A copy whose item the sheet no longer holds keeps its content; only its name follows the stash.
  const named = <T extends { name: string; stashId?: number }>(c: T): T => {
    const row = c.stashId ? stash.get(c.stashId) : undefined;
    const content = row?.kind === "equipment" ? equipmentContent(row) : null;
    const name = content && typeof content.name === "string" ? `${content.name}${DM_COPY_SUFFIX}` : null;
    return name && name !== c.name ? { ...c, name } : c;
  };
  const weapon = (c: EquippedWeaponCopy): EquippedWeaponCopy => {
    const eq = held(c, "weapon");
    return eq ? dmWeaponCopy(eq) : named(c);
  };
  const armor = (c: EquippedArmorCopy): EquippedArmorCopy => {
    const eq = held(c, "armor");
    return eq ? dmArmorCopy(eq, c.bodypart, c.hp) : named(c);
  };
  const shield = (c: EquippedShieldCopy): EquippedShieldCopy => {
    const eq = held(c, "shield");
    return eq ? dmShieldCopy(eq, c.hp) : named(c);
  };
  return {
    ...data,
    questItems: data.questItems.map(quest),
    questItemsArchived: data.questItemsArchived.map(quest),
    // A worn armour piece or shield shows its copy's HP, the one the player changes.
    dmEquipment: dmItemsWithWornHp(data, dmEquipment),
    equippedWeapons: data.equippedWeapons.map(weapon),
    equippedArmor: data.equippedArmor.map(armor),
    equippedShield: data.equippedShield ? shield(data.equippedShield) : data.equippedShield,
  };
}

// ---------------------------------------------------------------------------
// Writing: every item/equipment that reaches a session or a character is a
// stash entry. Content edited through a placement is written to the stash
// entry. A new card in a session always gets its own entry: reusing an
// existing one is an explicit choice, made with "Take from the stash", which
// places it by id. Linking by name here caught a card while its name was being
// typed ("Svärd" on the way to "Svärdet av Ask"), and the next save wrote the
// new card over the existing entry everywhere it was placed.
// ---------------------------------------------------------------------------

async function createEntry(
  conn: Conn,
  campaignId: number,
  kind: StashKind,
  content: Record<string, unknown>,
  stash: StashMap,
): Promise<number> {
  const [row] = await conn
    .insert(campaignItems)
    .values({ campaignId, kind, data: content })
    .returning({ id: campaignItems.id });
  stash.set(row.id, { id: row.id, kind, data: content });
  return row.id;
}

/**
 * The entry of the kind with the content's name. Only for hand-overs to a
 * character (resolveStashId), which never write content back to the entry.
 */
function entryNamed(stash: StashMap, kind: StashKind, content: Record<string, unknown>): number | undefined {
  const name = typeof content.name === "string" ? norm(content.name) : "";
  for (const row of stash.values()) {
    if (row.kind === kind && typeof row.data.name === "string" && norm(row.data.name) === name) return row.id;
  }
  return undefined;
}

/**
 * Writes the content keys to the entry in one statement, against the stored
 * row (rule 11): the map was read without a lock, and the DM may have saved
 * the entry on the stash page since. Keys outside the content stay as stored.
 */
async function writeThrough(conn: Conn, row: StashRow, content: Record<string, unknown>): Promise<void> {
  const merged = sql`${campaignItems.data} || ${JSON.stringify(content)}::jsonb`;
  const [written] = await conn
    .update(campaignItems)
    .set({ data: merged, updatedAt: new Date() })
    .where(and(eq(campaignItems.id, row.id), sql`${campaignItems.data} IS DISTINCT FROM (${merged})`))
    .returning({ data: campaignItems.data });
  row.data = written ? written.data : { ...row.data, ...content };
}

/** A stash NPC whose text changed in this write: the sessions placing it follow. */
type NpcChange = { stashId: number; from: string; content: StashNpc };

/** An NPC's name, role and description as the entry holds them, or null when there is no name. */
function npcTextOf(v: unknown): StashNpc | null {
  if (!isRecord(v)) return null;
  const parsed = StashNpcSchema.safeParse(Object.fromEntries(STASH_NPC_KEYS.map((k) => [k, v[k]])));
  return parsed.success ? parsed.data : null;
}

const sameNpcText = (a: StashNpc | null, b: StashNpc | null): boolean =>
  a !== null && b !== null && STASH_NPC_KEYS.every((k) => a[k] === b[k]);

/**
 * Writes an NPC's content to its entry like writeThrough, and says when its
 * text changed. The text before is read from the row under a lock: the map
 * may be older than an edit made on the stash page.
 */
async function writeNpcThrough(conn: Conn, row: StashRow, content: StashNpc): Promise<NpcChange | null> {
  const [locked] = await conn
    .select({ data: campaignItems.data })
    .from(campaignItems)
    .where(eq(campaignItems.id, row.id))
    .for("update");
  await writeThrough(conn, row, content);
  if (!locked || sameNpcText(npcTextOf(locked.data), content)) return null;
  return { stashId: row.id, from: nameOf(locked.data), content };
}

/**
 * Brings every session of the campaign that places a changed stash NPC in
 * line with the entry, locked sessions and trashed ones
 * Too, in the caller's transaction: each placement
 * carries the entry's text, and a rename moves the links (syncNpcInSession).
 * The copies have to follow every change, from the stash page too: a session
 * save tells an edit from a stale card by comparing with them, and a
 * copy left with the old text hid an edit back to that text. `current` is the
 * session being saved, whose patch is not stored yet: its keys are changed in
 * the patch itself.
 */
async function syncNpcPlacements(
  conn: Conn,
  campaignId: number,
  change: NpcChange,
  current?: { sessionId: number; patch: Record<string, unknown> },
): Promise<void> {
  const placesIt = sql`${gameSessions.data} -> 'npcs' @> ${JSON.stringify([{ stashId: change.stashId }])}::jsonb`;
  const rows = await conn
    .select({ id: gameSessions.id, data: gameSessions.data })
    .from(gameSessions)
    .where(and(eq(gameSessions.campaignId, campaignId), current ? sql`(${placesIt} OR ${gameSessions.id} = ${current.sessionId})` : placesIt))
    .orderBy(gameSessions.id)
    .for("update");
  const to = change.content.name;
  const renamed = change.from !== "" && change.from !== to.trim();
  for (const s of rows) {
    const stored = isRecord(s.data) ? s.data : {};
    const own = current?.sessionId === s.id ? current.patch : null;
    const data = own ? { ...stored, ...own } : stored;
    const npcs = Array.isArray(data.npcs) ? data.npcs : [];
    if (renamed && npcNameTaken(npcs, (n) => n.stashId === change.stashId, change.from, to)) {
      console.warn(`[stash] NPC ${change.stashId} renamed: the links by name in session ${s.id} stay, since another NPC there has the old or the new name`);
    }
    const changes = syncNpcInSession(data, change.stashId, change.content, change.from);
    const toStore: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(changes)) {
      if (own && key in own) own[key] = value;
      else toStore[key] = value;
    }
    if (Object.keys(toStore).length === 0) continue;
    // Only the copies of the text changed: nothing the session shows, so its
    // time of change stays (the data migration reads it as the DM's last edit).
    const shown = Object.keys(toStore).some((k) => k !== "npcs");
    await conn
      .update(gameSessions)
      .set({ data: sql`${gameSessions.data} || ${JSON.stringify(toStore)}::jsonb`, ...(shown ? { updatedAt: new Date() } : {}) })
      .where(eq(gameSessions.id, s.id));
  }
}

/** A stash place whose name or description changed in this write: the sessions visiting or linking to it follow. */
type PlaceChange = { stashId: number; content: { name: string; description: string } };

/** A place's name and description as the entry or a visit holds them, or null when there is no name. */
function placeTextOf(v: unknown): PlaceChange["content"] | null {
  if (!isRecord(v)) return null;
  const parsed = StashPlaceSchema.safeParse(Object.fromEntries(STASH_PLACE_KEYS.map((k) => [k, v[k]])));
  return parsed.success ? { name: parsed.data.name, description: parsed.data.description } : null;
}

const samePlaceText = (a: PlaceChange["content"] | null, b: PlaceChange["content"] | null): boolean =>
  a !== null && b !== null && a.name === b.name && a.description === b.description;

/** Whether an error is the unique index on a campaign's place names refusing a write. */
function isPlaceNameTaken(err: unknown): boolean {
  for (let e: unknown = err, depth = 0; e && depth < 4; depth++) {
    const x = e as { code?: unknown; constraint_name?: unknown; constraint?: unknown; cause?: unknown };
    if (x.code === "23505" && (x.constraint_name === PLACE_NAME_INDEX || x.constraint === PLACE_NAME_INDEX)) return true;
    e = x.cause;
  }
  return false;
}

/**
 * Runs a write that may give a place the name of another place in the
 * campaign; the unique index refuses it, and that is a placeNameTaken error
 * (409) instead of a 500.
 */
async function guardPlaceName<T>(name: string, write: () => Promise<T>, campaignId?: number): Promise<T> {
  try {
    return await write();
  } catch (err) {
    if (isPlaceNameTaken(err)) throw new CodedHttpError(409, "placeNameTaken", { name: (campaignId !== undefined && (await existingPlaceName(campaignId, name))) || name.trim() });
    throw err;
  }
}

/**
 * The name of the place that already has this name in the campaign, as it is
 * spelled there (the error names that place, not the typed one). Read outside
 * the failed write's transaction.
 */
async function existingPlaceName(campaignId: number, name: string): Promise<string | null> {
  const [row] = await db
    .select({ name: sql<string>`${campaignItems.data} ->> 'name'` })
    .from(campaignItems)
    .where(
      and(
        eq(campaignItems.campaignId, campaignId),
        eq(campaignItems.kind, "place"),
        sql`lower(btrim(${campaignItems.data} ->> 'name')) = lower(btrim(${name}))`,
      ),
    )
    .limit(1);
  return row?.name ?? null;
}

/** The stash place with this name (names are unique per campaign), if any. */
function placeNamed(stash: StashMap, name: string): StashRow | undefined {
  const key = norm(name);
  for (const row of stash.values()) if (row.kind === "place" && norm(nameOf(row.data)) === key) return row;
  return undefined;
}

/** Writes a place's text to its entry like writeNpcThrough, and says when it changed. */
async function writePlaceThrough(conn: Conn, row: StashRow, content: PlaceChange["content"]): Promise<PlaceChange | null> {
  const [locked] = await conn
    .select({ data: campaignItems.data })
    .from(campaignItems)
    .where(eq(campaignItems.id, row.id))
    .for("update");
  await guardPlaceName(content.name, () => writeThrough(conn, row, content));
  if (!locked || samePlaceText(placeTextOf(locked.data), content)) return null;
  return { stashId: row.id, content };
}

/**
 * Brings every session of the campaign in line with a changed stash place,
 * locked and trashed ones too, in the caller's transaction: each visit carries
 * the place's name and description, and each link with its id its name
 * (syncPlaceInSession). Links name places in every list, so every session of
 * the campaign is read (and locked, in id order). Only copies change: the
 * reads show the place's text anyway, so no session's time of change moves.
 * `current` is the session being saved, as in syncNpcPlacements.
 */
async function syncPlacePlacements(
  conn: Conn,
  campaignId: number,
  change: PlaceChange,
  current?: { sessionId: number; patch: Record<string, unknown> },
): Promise<void> {
  const rows = await conn
    .select({ id: gameSessions.id, data: gameSessions.data })
    .from(gameSessions)
    .where(eq(gameSessions.campaignId, campaignId))
    .orderBy(gameSessions.id)
    .for("update");
  for (const s of rows) {
    const stored = isRecord(s.data) ? s.data : {};
    const own = current?.sessionId === s.id ? current.patch : null;
    const changes = syncPlaceInSession(own ? { ...stored, ...own } : stored, change.stashId, change.content);
    const toStore: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(changes)) {
      if (own && key in own) own[key] = value;
      else toStore[key] = value;
    }
    if (Object.keys(toStore).length === 0) continue;
    await conn
      .update(gameSessions)
      .set({ data: sql`${gameSessions.data} || ${JSON.stringify(toStore)}::jsonb` })
      .where(eq(gameSessions.id, s.id));
  }
}

/**
 * The locks a session save may need on stash entries, taken before the save
 * locks its own session row. Every such path locks in the same order: the
 * entries (in id order), then the sessions (in id order), as
 * updateStashEntry, placeStashEntry, deleteStashEntry and the data
 * migrations do. A save locked the session first and the entry after, the
 * stash page the other way round, and the two could deadlock. The entries of
 * every card are locked, items and equipment too: the save may write a card's
 * content through to its entry (writeThrough), and a delete of the entry
 * must wait for the save or the save for it. An NPC whose text
 * changes in the save is synced in every session placing it
 * (syncNpcPlacements), and a place in every session of the campaign
 * (syncPlacePlacements), so those sessions are locked here too.
 * Called inside the save's transaction. Locks in the order of LOCK ORDER
 * (character-actions.ts).
 * The entries of the stored cards are locked as well, read without a lock:
 * a merge with the base may bring those cards into the save.
 */
export async function lockStashForSave(tx: Tx, sessionId: number, userId: string, patch: Record<string, unknown> | undefined): Promise<void> {
  const patchCards = (key: LinkedKey): unknown[] => (patch && Array.isArray(patch[key]) ? patch[key] : []);
  if (!STASH_SESSION_KEYS.some((key) => patchCards(key).length > 0)) return;
  const npcCards = patchCards("npcs");
  const placeCards = patchCards("places");
  const [session] = await tx
    .select({ campaignId: gameSessions.campaignId, data: gameSessions.data })
    .from(gameSessions)
    .where(and(eq(gameSessions.id, sessionId), eq(gameSessions.userId, userId)));
  if (!session) return;
  const storedList = (key: LinkedKey): unknown[] =>
    isRecord(session.data) && Array.isArray(session.data[key]) ? session.data[key] : [];
  const cards = STASH_SESSION_KEYS.flatMap((key) => [...patchCards(key), ...storedList(key)]);
  const ids = [...new Set(cards.map(stashIdOf).filter((id): id is number => id !== null))].sort((a, b) => a - b);
  if (ids.length === 0) return;
  const entries = await tx
    .select({ id: campaignItems.id, kind: campaignItems.kind, data: campaignItems.data })
    .from(campaignItems)
    .where(and(inArray(campaignItems.id, ids), eq(campaignItems.campaignId, session.campaignId)))
    .orderBy(campaignItems.id)
    .for("update");
  const edits = (list: unknown[], e: { id: number }, same: (c: unknown) => boolean): boolean =>
    list.some((c) => stashIdOf(c) === e.id && nameOf(c) !== "" && !same(c));
  const placeChanged = entries.some((e) => e.kind === "place" && edits(placeCards, e, (c) => samePlaceText(placeTextOf(c), placeTextOf(e.data))));
  if (placeChanged) {
    await tx.select({ id: gameSessions.id }).from(gameSessions).where(eq(gameSessions.campaignId, session.campaignId)).orderBy(gameSessions.id).for("update");
    return;
  }
  const changed = entries
    .filter((e) => e.kind === "npc" && edits(npcCards, e, (c) => sameNpcText(npcTextOf(c), npcTextOf(e.data))))
    .map((e) => e.id);
  if (changed.length === 0) return;
  const placesOne = or(...changed.map((id) => sql`${gameSessions.data} -> 'npcs' @> ${JSON.stringify([{ stashId: id }])}::jsonb`));
  await tx
    .select({ id: gameSessions.id })
    .from(gameSessions)
    .where(and(eq(gameSessions.campaignId, session.campaignId), sql`(${placesOne} OR ${gameSessions.id} = ${sessionId})`))
    .orderBy(gameSessions.id)
    .for("update");
}

/** The session data lists linkSessionPatch links to the stash. */
type LinkedKey = (typeof STASH_SESSION_KEYS)[number];

/**
 * Links the NPCs, places, items and equipment in a (sanitised) session data
 * patch to the stash and returns the patch with stashIds set. Called inside the
 * session update, with the session's id when it is a stored session (a
 * renamed NPC's links then move in it too).
 */
export async function linkSessionPatch(
  conn: Conn,
  campaignId: number,
  patch: Record<string, unknown>,
  stored: unknown = {},
  sessionId?: number,
): Promise<Record<string, unknown>> {
  if (!STASH_SESSION_KEYS.some((key) => Array.isArray(patch[key]))) return patch;
  const stash = await getStashMap(campaignId, conn);
  const out = { ...patch };
  // A card's content is written to its stash entry only when it changed
  // since this session last stored it, i.e. it was edited in this editor. Every
  // save used to write every card back, so a second placement of the same
  // entry, or an editor that had not seen an edit made on the stash page,
  // wrote old text back over the entry.
  const before = typeof stored === "object" && stored !== null ? (stored as Record<string, unknown>) : {};
  const storedCards = (key: LinkedKey): Record<string, unknown>[] =>
    Array.isArray(before[key]) ? (before[key] as Record<string, unknown>[]) : [];
  const changedSince = (key: LinkedKey, stashId: number, content: Record<string, unknown>): boolean => {
    const copies = storedCards(key).filter((c) => c.stashId === stashId);
    if (copies.length === 0) return true;
    return !copies.some((c) => Object.entries(content).every(([k, v]) => JSON.stringify(c[k] ?? null) === JSON.stringify(v ?? null)));
  };

  if (Array.isArray(patch.items)) {
    out.items = [];
    for (const raw of patch.items as SessionItem[]) {
      const it = SessionItemSchema.parse(raw);
      if (!it.name.trim()) {
        (out.items as SessionItem[]).push({ ...it, stashId: null });
        continue;
      }
      const content = { name: it.name.trim(), description: it.description };
      const row = it.stashId ? stash.get(it.stashId) : undefined;
      let stashId: number;
      if (row && row.kind === "quest") {
        if (changedSince("items", row.id, content)) await writeThrough(conn, row, content);
        stashId = row.id;
      } else {
        stashId = await createEntry(conn, campaignId, "quest", content, stash);
      }
      (out.items as SessionItem[]).push({ ...it, stashId });
    }
  }

  if (Array.isArray(patch.equipment)) {
    out.equipment = [];
    for (const raw of patch.equipment as SessionEquipment[]) {
      const eq = SessionEquipmentSchema.parse(raw);
      if (!eq.name.trim()) {
        (out.equipment as SessionEquipment[]).push({ ...eq, stashId: null });
        continue;
      }
      const parsed = StashEquipmentSchema.safeParse(
        Object.fromEntries(STASH_EQUIPMENT_KEYS.map((k) => [k, eq[k]])),
      );
      if (!parsed.success) {
        (out.equipment as SessionEquipment[]).push(eq);
        continue;
      }
      // A card saved before the card set maxHp with its HP: the HP is the max.
      if (!parsed.data.maxHp && parsed.data.hp) parsed.data.maxHp = parsed.data.hp;
      const row = eq.stashId ? stash.get(eq.stashId) : undefined;
      let stashId: number;
      if (row && row.kind === "equipment") {
        if (changedSince("equipment", row.id, parsed.data)) await writeThrough(conn, row, parsed.data);
        stashId = row.id;
      } else {
        stashId = await createEntry(conn, campaignId, "equipment", parsed.data, stash);
      }
      (out.equipment as SessionEquipment[]).push({ ...eq, stashId });
    }
  }

  // NPCs: as items, and the same entry may be placed several times in one
  // session. A card whose name is cleared keeps its entry: it is being
  // renamed, and the new name is written to the entry once it is typed.
  const changes: NpcChange[] = [];
  if (Array.isArray(patch.npcs)) {
    const storedNpcs = storedCards("npcs");
    // Entries this session placed before the save. A card of any other entry
    // was just placed ("Take from the stash", the MCP linking on a name): a
    // placement changes nothing in the entry, so its text is not written to it.
    const placedBefore = new Set(storedNpcs.map(stashIdOf).filter((id): id is number => id !== null));
    // Names of the session's own copies of NPCs (cards stored without an
    // entry, from before NPCs were in the stash): the entry such a card gets
    // is marked for the data migration (NPC_FROM_COPY_KEY).
    const copies = new Set(storedNpcs.filter((c) => stashIdOf(c) === null).map((c) => norm(nameOf(c))).filter(Boolean));
    const written = new Set<number>();
    const npcs: SessionNpc[] = [];
    for (const raw of patch.npcs as SessionNpc[]) {
      const npc = SessionNpcSchema.parse(raw);
      const row = npc.stashId ? stash.get(npc.stashId) : undefined;
      const linked = row?.kind === "npc" ? row : undefined;
      if (!npc.name.trim()) {
        npcs.push({ ...npc, stashId: linked ? linked.id : null });
        continue;
      }
      const content = StashNpcSchema.parse(Object.fromEntries(STASH_NPC_KEYS.map((k) => [k, npc[k]])));
      let stashId: number;
      if (linked) {
        if (placedBefore.has(linked.id) && changedSince("npcs", linked.id, content)) {
          const change = await writeNpcThrough(conn, linked, content);
          if (change) changes.push(change);
          written.add(linked.id);
        }
        stashId = linked.id;
      } else {
        const fromCopy = copies.has(norm(content.name)) ? { [NPC_FROM_COPY_KEY]: true } : {};
        stashId = await createEntry(conn, campaignId, "npc", { ...content, ...fromCopy }, stash);
      }
      npcs.push({ ...npc, stashId });
    }
    // Every card of an entry written or just placed carries the entry's text,
    // so the session's stored copies of one NPC are always the same: the sync
    // then tells an edit from a card that is only stale by comparing with them.
    out.npcs = npcs.map((n) => {
      if (!n.stashId || !n.name.trim() || (placedBefore.has(n.stashId) && !written.has(n.stashId))) return n;
      const row = stash.get(n.stashId);
      const content = row ? npcContent(row) : null;
      return content ? { ...n, ...content } : n;
    });
  }

  // Places: as NPCs. A new visit by name is a new place: a place of that name
  // in the stash is visited by picking it (the place list, "Take from the
  // stash"), so a visit whose name is still being typed never takes over a
  // place with the name typed so far. A new visit with a taken name is a
  // placeNameTaken error.
  const placeChanges: PlaceChange[] = [];
  if (Array.isArray(patch.places)) {
    const storedPlaces = storedCards("places");
    const placedBefore = new Set(storedPlaces.map(stashIdOf).filter((id): id is number => id !== null));
    // Visits stored without an entry, from before places were in the stash.
    // They stay as they are until a one-off data migration makes them visits
    // of one place per name; linking them here would join visits whose descriptions differ
    // before the DM has seen the migration's report.
    const copies = new Set(storedPlaces.filter((c) => stashIdOf(c) === null).map((c) => norm(nameOf(c))).filter(Boolean));
    const created = new Set<number>();
    const written = new Set<number>();
    const visits: SessionPlace[] = [];
    for (const raw of patch.places as SessionPlace[]) {
      const visit = SessionPlaceSchema.parse(raw);
      const row = visit.stashId ? stash.get(visit.stashId) : undefined;
      const linked = row?.kind === "place" ? row : undefined;
      if (!visit.name.trim()) {
        visits.push({ ...visit, stashId: linked ? linked.id : null });
        continue;
      }
      const content = { name: visit.name.trim(), description: visit.description };
      if (linked) {
        if (placedBefore.has(linked.id) && changedSince("places", linked.id, content)) {
          const change = await writePlaceThrough(conn, linked, content);
          if (change) placeChanges.push(change);
          written.add(linked.id);
        }
        visits.push({ ...visit, stashId: linked.id });
        continue;
      }
      if (copies.has(norm(content.name))) {
        visits.push({ ...visit, stashId: null });
        continue;
      }
      // Two new visits with one name in the same save are one new place.
      const same = placeNamed(stash, content.name);
      if (same && !created.has(same.id)) throw new CodedHttpError(409, "placeNameTaken", { name: nameOf(same.data) || content.name });
      const stashId = same
        ? same.id
        : await guardPlaceName(content.name, () => createEntry(conn, campaignId, "place", { ...content, wikiSlug: null }, stash), campaignId);
      created.add(stashId);
      visits.push({ ...visit, stashId });
    }
    // Every visit of a place written or just visited carries the place's text,
    // so the session's copies of one place are always the same (as NPCs).
    out.places = visits.map((v) => {
      if (!v.stashId || !v.name.trim() || (placedBefore.has(v.stashId) && !written.has(v.stashId))) return v;
      const row = stash.get(v.stashId);
      const content = row ? placeContent(row) : null;
      return content ? { ...v, ...content } : v;
    });
  }

  const current = sessionId ? { sessionId, patch: out } : undefined;
  for (const change of changes) await syncNpcPlacements(conn, campaignId, change, current);
  for (const change of placeChanges) await syncPlacePlacements(conn, campaignId, change, current);
  return out;
}

/**
 * The stash entry an item/equipment handed to a character belongs to: found
 * by id, then by name, else created. In the hand-over's transaction, so a
 * refused hand-over leaves no entry behind. A created entry is checked as one
 * made on the stash page: the field sizes and the stash count (limits.ts) and
 * the campaign owner's data budget (data-budget.ts).
 */
export async function resolveStashId(
  tx: Tx,
  campaignId: number,
  kind: "quest" | "equipment",
  content: Record<string, unknown>,
  stashId?: number,
): Promise<number> {
  const stash = await getStashMap(campaignId, tx);
  if (stashId) {
    const row = stash.get(stashId);
    if (row && row.kind === kind) return row.id;
  }
  const clean = STASH_KIND_TABLE[kind].contentSchema.parse(content);
  const named = entryNamed(stash, kind, clean);
  if (named !== undefined) return named;
  await assertFieldSizes(clean, tx);
  await assertStashUnderCount(campaignId, kind, tx);
  const id = await createEntry(tx, campaignId, kind, clean, stash);
  const owner = await campaignOwner(tx, campaignId);
  if (owner) await assertWithinBudget(tx, owner);
  return id;
}

/**
 * Holds (shares) the entry a hand-over gives, inside the hand-over's
 * transaction and before it locks any character: the lock order of every
 * stash path, entries first. resolveStashId found the entry without a lock,
 * so a delete may have come in between; false then, and nothing is given. A
 * delete that starts later waits for the hand-over and then sees the
 * character hold the entry (deleteStashEntry).
 */
export async function lockStashEntryForGive(tx: Tx, campaignId: number, kind: "quest" | "equipment", stashId: number): Promise<boolean> {
  const [row] = await tx
    .select({ id: campaignItems.id })
    .from(campaignItems)
    .where(and(eq(campaignItems.id, stashId), eq(campaignItems.campaignId, campaignId), eq(campaignItems.kind, kind)))
    .for("share");
  return row !== undefined;
}

/** A stash entry of the DM's equipment as the custom shop reads it under its lock. */
export type ShopStashRow = { id: number; data: Record<string, unknown>; price: string | null; stock: number; included: boolean };

/**
 * The DM equipment entry a custom-shop purchase buys, locked FOR NO KEY
 * UPDATE inside the purchase's transaction and before the campaign and the
 * character (LOCK ORDER step 1): the lock the purchase's UPDATE of the stock
 * needs. It waits for and blocks another purchase of the entry, a give (FOR
 * SHARE), an edit, a delete or a session save (FOR UPDATE) and the DM's shop
 * edit, so the last one in stock goes to one buyer. Undefined when the entry
 * is gone, in another campaign or not equipment.
 */
export async function lockStashEntryForShop(tx: Tx, campaignId: number, stashId: number): Promise<ShopStashRow | undefined> {
  const [row] = await tx
    .select({
      id: campaignItems.id,
      data: campaignItems.data,
      price: campaignItems.shopPrice,
      stock: campaignItems.shopStock,
      included: campaignItems.shopIncluded,
    })
    .from(campaignItems)
    .where(and(eq(campaignItems.id, stashId), eq(campaignItems.campaignId, campaignId), eq(campaignItems.kind, "equipment")))
    .for("no key update");
  return row;
}

/** The name and full HP of the DM equipment an entry holds; null when its content does not parse. */
function shopContent(data: Record<string, unknown>): { name: string; hp?: number; maxHp: number | null; equipment: ShopDmOffer["equipment"] } | null {
  const parsed = StashEquipmentSchema.safeParse(data);
  if (!parsed.success) return null;
  return { name: parsed.data.name, hp: parsed.data.hp, maxHp: parsed.data.maxHp ?? parsed.data.hp ?? null, equipment: parsed.data };
}

/**
 * The priced DM equipment among `stashIds` in the campaign, read without a
 * lock: what a repair of the DM's equipment is priced from. Being ticked into
 * the custom shop does not matter, since a repair is no sale.
 */
export async function loadDmShopSources(conn: Conn, campaignId: number, stashIds: readonly number[]): Promise<ShopDmSource[]> {
  const ids = [...new Set(stashIds)].filter((id) => StashRowIdSchema.safeParse(id).success).slice(0, MAX_STASH_IDS_PER_READ);
  if (ids.length === 0) return [];
  const rows = await conn
    .select({ id: campaignItems.id, data: campaignItems.data, price: campaignItems.shopPrice })
    .from(campaignItems)
    .where(and(inArray(campaignItems.id, ids), eq(campaignItems.campaignId, campaignId), eq(campaignItems.kind, "equipment"), isNotNull(campaignItems.shopPrice)))
    .orderBy(campaignItems.id);
  const out: ShopDmSource[] = [];
  for (const r of rows) {
    const content = shopContent(r.data);
    if (content && r.price !== null) {
      const source: ShopDmSource = { stashId: r.id, name: content.name, price: r.price, maxHp: content.maxHp };
      if (content.hp !== undefined) source.hp = content.hp;
      out.push(source);
    }
  }
  return out;
}

/** The DM equipment the custom shop offers: ticked, with a price, in the stash's order. */
export async function loadDmShopItems(conn: Conn, campaignId: number): Promise<ShopDmOffer[]> {
  const rows = await conn
    .select({ id: campaignItems.id, data: campaignItems.data, price: campaignItems.shopPrice, stock: campaignItems.shopStock })
    .from(campaignItems)
    .where(
      and(eq(campaignItems.campaignId, campaignId), eq(campaignItems.kind, "equipment"), eq(campaignItems.shopIncluded, true), isNotNull(campaignItems.shopPrice)),
    )
    .orderBy(campaignItems.sortOrder, campaignItems.id);
  const out: ShopDmOffer[] = [];
  for (const r of rows) {
    const content = shopContent(r.data);
    if (content && r.price !== null) out.push({ stashId: r.id, price: r.price, stock: r.stock, equipment: content.equipment });
  }
  return out;
}

// ---------------------------------------------------------------------------
// The stash as a list, with where each entry is (DM view)
// ---------------------------------------------------------------------------

/** The character lists that hold stash entries, and whether a list is the archived one. */
const HOLDINGS = [["questItems", false], ["questItemsArchived", true], ["dmEquipment", false]] as const;
type HoldingKey = (typeof HOLDINGS)[number][0];

export async function listStash(campaignId: number): Promise<StashEntry[]> {
  const rows = await db
    .select()
    .from(campaignItems)
    .where(eq(campaignItems.campaignId, campaignId))
    .orderBy(campaignItems.sortOrder, campaignItems.id);

  const placements = new Map<number, StashPlacement[]>();
  const holders = new Map<number, StashHolder[]>();
  const uses = new Map<number, StashEnemyUse[]>();
  const links = new Map<number, StashLink[]>();
  const push = <T>(m: Map<number, T[]>, id: number | null | undefined, v: T) => {
    if (!id) return;
    const list = m.get(id) ?? [];
    list.push(v);
    m.set(id, list);
  };

  const sessions = await db
    .select({ id: gameSessions.id, number: gameSessions.sessionNumber, title: gameSessions.title, data: gameSessions.data })
    .from(gameSessions)
    .where(and(eq(gameSessions.campaignId, campaignId), isNull(gameSessions.deletedAt)));
  const roster = await getCampaignRoster(campaignId);
  const chars = await db
    .select({ id: characters.id, name: characters.name, data: characters.data })
    .from(characters)
    .where(and(eq(characters.campaignId, campaignId), isNull(characters.deletedAt)));
  const stash: StashMap = new Map();
  for (const r of rows) if (isKind(r.kind)) stash.set(r.id, { id: r.id, kind: r.kind, data: r.data });
  for (const s of sessions) {
    const parsed = SessionDataSchema.safeParse(s.data);
    if (!parsed.success) continue;
    // Who it is shared with by their current names, places by theirs, and the
    // holders as the characters hold them.
    const data = withCurrentHolders(withCurrentPlaceNames(withCurrentNames(parsed.data, roster), placeNames(stash)), chars);
    const plan = buildScenePlan(data);
    const sceneOf = (key: LinkedKey, index: number): string | null => {
      // A visit is not in a scene: scenes are at a place.
      if (key === "places") return null;
      const scene = plan.scenes.find((sc) => sc[key].includes(index));
      return scene ? data.encounters[scene.index].name || null : null;
    };
    for (const key of STASH_SESSION_KEYS) {
      const list: (SessionItem | SessionEquipment | SessionNpc | SessionPlace)[] = data[key];
      list.forEach((p, index) => {
        push(placements, p.stashId, {
          sessionId: s.id,
          sessionNumber: s.number,
          sessionTitle: s.title ?? "",
          scene: sceneOf(key, index),
          plannedLocation: "plannedLocation" in p ? p.plannedLocation : "",
          day: p.day,
          time: p.time,
          found: "found" in p ? p.found : null,
          met: "status" in p ? p.status === "used" : null,
          visited: "visited" in p ? p.visited : null,
          givenTo: "givenTo" in p ? p.givenTo : [],
          visibleTo: p.visibleTo,
        });
      });
    }
    // Copies of enemy templates, one use per encounter (the encounter is the scene).
    for (const enc of data.encounters) {
      const counts = new Map<number, number>();
      for (const enemy of enc.enemies) {
        if (enemy.templateId) counts.set(enemy.templateId, (counts.get(enemy.templateId) ?? 0) + 1);
      }
      for (const [templateId, count] of counts) {
        push(uses, templateId, {
          sessionId: s.id,
          sessionNumber: s.number,
          sessionTitle: s.title ?? "",
          scene: enc.name || null,
          day: enc.day,
          time: enc.time,
          count,
        });
      }
    }
    // What links to a place by its id.
    for (const link of PLACE_LINKS) {
      const list: Record<string, unknown>[] = data[link.key];
      for (const el of list) {
        const ref = heldRef(link, el);
        if (!ref) continue;
        const name = [el.name, el.title, el.text, el.description].find((v): v is string => typeof v === "string" && v.trim() !== "") ?? "";
        push(links, ref.id, { sessionId: s.id, sessionNumber: s.number, sessionTitle: s.title ?? "", list: link.key, name });
      }
    }
  }

  for (const c of chars) {
    const d = c.data as Partial<Record<HoldingKey, unknown[]>>;
    for (const [key, archived] of HOLDINGS) {
      for (const raw of d[key] ?? []) {
        const id = (raw as { stashId?: unknown })?.stashId;
        if (typeof id === "number") push(holders, id, { characterId: c.id, characterName: c.name, archived });
      }
    }
  }

  // What the trash uses, counted as deleteStashEntry counts it.
  const [trashedSessions, trashedChars] = await Promise.all([
    db.select({ data: gameSessions.data }).from(gameSessions).where(and(eq(gameSessions.campaignId, campaignId), isNotNull(gameSessions.deletedAt))),
    db.select({ data: characters.data }).from(characters).where(and(eq(characters.campaignId, campaignId), isNotNull(characters.deletedAt))),
  ]);
  const inTrash = (stashId: number): boolean =>
    trashedSessions.some((s) => sessionUses(s.data, stashId)) || trashedChars.some((c) => characterHolds(c.data, stashId));

  return rows
    .filter((r): r is typeof r & { kind: StashKind } => isKind(r.kind))
    .map((r) => ({
      id: r.id,
      kind: r.kind,
      data: r.data,
      sortOrder: r.sortOrder,
      createdAt: r.createdAt.toISOString(),
      updatedAt: r.updatedAt.toISOString(),
      placements: placements.get(r.id) ?? [],
      holders: holders.get(r.id) ?? [],
      uses: r.kind === "enemy" ? (uses.get(r.id) ?? []) : [],
      links: links.get(r.id) ?? [],
      inTrash: inTrash(r.id),
      shop: r.kind === "equipment" ? { price: r.shopPrice, stock: r.shopStock, included: r.shopIncluded } : null,
    }));
}

export async function createStashEntry(campaignId: number, kind: StashKind, data: Record<string, unknown>) {
  // The new entry counts against the DM's data budget (data-budget.ts), which rolls the insert back.
  return db.transaction(async (tx) => {
    const [row] = await guardPlaceName(nameOf(data), () => tx.insert(campaignItems).values({ campaignId, kind, data }).returning(), campaignId);
    const owner = await campaignOwner(tx, campaignId);
    if (owner) await assertWithinBudget(tx, owner);
    return row;
  });
}

/**
 * Replaces an entry's content (the stash page). A changed NPC is synced in
 * every session placing it, in the same transaction (syncNpcPlacements): the
 * copies of its text, and the links when it was renamed. A changed place is
 * synced in every session of the campaign (syncPlacePlacements).
 */
export async function updateStashEntry(campaignId: number, stashId: number, data: Record<string, unknown>) {
  return db.transaction(async (tx) => {
    const where = and(eq(campaignItems.id, stashId), eq(campaignItems.campaignId, campaignId));
    const [before] = await tx.select({ kind: campaignItems.kind, data: campaignItems.data }).from(campaignItems).where(where).for("update");
    if (!before) return null;
    // The data budget (data-budget.ts) counts the entry with the session
    // copies it is synced to, so the account's size is read before them.
    const owner = await campaignOwner(tx, campaignId);
    const bytesBefore = owner ? await accountDataBytes(tx, owner) : 0;
    // An entry made from a session's copy of an NPC stays one for the data migration.
    const mark = before.data[NPC_FROM_COPY_KEY] === true ? { [NPC_FROM_COPY_KEY]: true } : {};
    const [row] = await guardPlaceName(
      nameOf(data),
      () => tx.update(campaignItems).set({ data: { ...data, ...mark }, updatedAt: new Date() }).where(where).returning(),
      campaignId,
    );
    const content = before.kind === "npc" ? npcTextOf(data) : null;
    if (content && !sameNpcText(npcTextOf(before.data), content)) {
      await syncNpcPlacements(tx, campaignId, { stashId, from: nameOf(before.data), content });
    }
    const place = before.kind === "place" ? placeTextOf(data) : null;
    if (place && !samePlaceText(placeTextOf(before.data), place)) {
      await syncPlacePlacements(tx, campaignId, { stashId, content: place });
    }
    if (owner) await assertWithinBudget(tx, owner, bytesBefore);
    return row ?? null;
  });
}

export async function getStashEntry(campaignId: number, stashId: number) {
  const rows = await db
    .select()
    .from(campaignItems)
    .where(and(eq(campaignItems.id, stashId), eq(campaignItems.campaignId, campaignId)));
  const row = rows[0];
  return row && isKind(row.kind) ? { ...row, kind: row.kind } : null;
}

/** Whether stored session data places the entry (a card with its id) or links to it as a place. */
function sessionUses(data: unknown, stashId: number): boolean {
  if (!isRecord(data)) return false;
  const placed = STASH_SESSION_KEYS.some((key) => {
    const list = data[key];
    return Array.isArray(list) && list.some((card) => stashIdOf(card) === stashId);
  });
  return placed || usesPlace(data, stashId);
}

/** Whether stored character data holds the entry (questItems, questItemsArchived, dmEquipment). */
function characterHolds(data: unknown, stashId: number): boolean {
  if (!isRecord(data)) return false;
  return HOLDINGS.some(([key]) => {
    const list = data[key];
    return Array.isArray(list) && list.some((held) => stashIdOf(held) === stashId);
  });
}

/**
 * Deletes an entry that is placed nowhere, linked to nowhere and held by no
 * one (else "in_use"), counting the sessions and characters in the trash
 * too, whatever the kind: a restored session or character would point at an
 * entry that is gone. Copies of an enemy template are not placements:
 * the template may go, and the copies stay as they are.
 * The check and the delete are one transaction, under the lock order of
 * every stash path (lockStashForSave): the entry, then the campaign's
 * sessions in id order. A save or a placement that places the entry has
 * either committed, and is seen here, or waits until the entry is gone and
 * then gives its card a new entry.
 */
export async function deleteStashEntry(campaignId: number, stashId: number): Promise<"deleted" | "not_found" | "in_use"> {
  return db.transaction(async (tx) => {
    const where = and(eq(campaignItems.id, stashId), eq(campaignItems.campaignId, campaignId));
    const [entry] = await tx.select({ id: campaignItems.id }).from(campaignItems).where(where).for("update");
    if (!entry) return "not_found";
    const sessions = await tx
      .select({ data: gameSessions.data })
      .from(gameSessions)
      .where(eq(gameSessions.campaignId, campaignId))
      .orderBy(gameSessions.id)
      .for("share");
    if (sessions.some((s) => sessionUses(s.data, stashId))) return "in_use";
    const held = await tx.select({ data: characters.data }).from(characters).where(eq(characters.campaignId, campaignId));
    if (held.some((c) => characterHolds(c.data, stashId))) return "in_use";
    await tx.delete(campaignItems).where(where);
    return "deleted";
  });
}

/** The session list element a new placement of the entry is, its content copied from the entry. */
function placementElement(
  entry: { kind: Exclude<StashKind, "enemy">; data: Record<string, unknown> },
  placement: Record<string, unknown>,
  live: readonly CharacterRef[],
): SessionItem | SessionEquipment | SessionNpc | SessionPlace {
  switch (entry.kind) {
    case "quest":
      return linkSharedEntry(SessionItemSchema.parse({ ...QuestItemSchema.partial().parse(entry.data), ...placement }), live);
    case "equipment":
      return linkSharedEntry(SessionEquipmentSchema.parse({ ...entry.data, ...placement }), live);
    case "npc":
      return linkSharedEntry(SessionNpcSchema.parse({ ...StashNpcSchema.partial().parse(entry.data), ...placement }), live);
    case "place": {
      // A visit: the place's name and description, and the visit's day, time and visibility.
      const content = StashPlaceSchema.partial().parse(entry.data);
      return linkSharedEntry(SessionPlaceSchema.parse({ ...placement, name: content.name ?? "", description: content.description ?? "" }), live);
    }
  }
}

/**
 * Places a stash entry in a session of the same campaign (appended
 * atomically). A kind that is never placed (an enemy template) is
 * "not_placeable".
 */
export async function placeStashEntry(
  campaignId: number,
  stashId: number,
  placement: {
    sessionId: number;
    plannedLocation: string;
    day: string | null;
    time: string | null;
    visibleTo?: string | string[];
    notes: string;
  },
): Promise<"placed" | "not_found" | "locked" | "not_placeable"> {
  return db.transaction(async (tx) => {
    // The entry is held (shared) until the placement is stored, entry before
    // session as in every NPC path: an edit on the stash page cannot land
    // between copying the entry's text and storing the copy, so the session's
    // copies of an NPC stay the same (syncNpcPlacements).
    const [row] = await tx
      .select()
      .from(campaignItems)
      .where(and(eq(campaignItems.id, stashId), eq(campaignItems.campaignId, campaignId)))
      .for("share");
    if (!row || !isKind(row.kind)) return "not_found";
    if (row.kind === "enemy") return "not_placeable";
    const entry = { kind: row.kind, data: row.data };
    const [session] = await tx
      .select({ id: gameSessions.id, status: gameSessions.status, data: gameSessions.data })
      .from(gameSessions)
      .where(and(eq(gameSessions.id, placement.sessionId), eq(gameSessions.campaignId, campaignId), isNull(gameSessions.deletedAt)));
    if (!session) return "not_found";
    if (session.status === "locked") return "locked";

    const key = STASH_KIND_TABLE[entry.kind].sessionKey;
    if (key === null) return "not_placeable";
    const visibleTo = placement.visibleTo ?? DEFAULT_PLACEMENT_VISIBILITY;
    // Character names it is shown to get their ids, as in a session save.
    const { live } = await getCampaignRoster(campaignId, tx);
    const placed0 = placementElement(entry, { ...placement, visibleTo, stashId }, live);
    // Its planned location gets the id of the place it names, as in a session save.
    const encounters: unknown[] = isRecord(session.data) && Array.isArray(session.data.encounters) ? session.data.encounters : [];
    const visits = isRecord(session.data) ? session.data.places : [];
    const linked = linkPlaceRefs({ [key]: [placed0] }, placeEntries(await getStashMap(campaignId, tx)), encounters.map(nameOf), visits);
    const element = (linked[key] as unknown[])[0];
    // The lock and the trash are checked in the UPDATE itself, so a session
    // locked or deleted after the read above is not written to.
    const placed = await tx
      .update(gameSessions)
      .set({
        data: sql`jsonb_set(${gameSessions.data}, ${`{${key}}`}::text[], coalesce(${gameSessions.data}->${key}, '[]'::jsonb) || ${JSON.stringify([element])}::jsonb)`,
        updatedAt: new Date(),
      })
      .where(and(eq(gameSessions.id, session.id), ne(gameSessions.status, "locked"), isNull(gameSessions.deletedAt)))
      .returning({ id: gameSessions.id });
    return placed.length > 0 ? "placed" : "locked";
  });
}
