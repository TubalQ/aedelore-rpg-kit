import { and, eq, isNull, ne, sql } from "drizzle-orm";
import { db } from "@/lib/db/client";
import { campaigns, campaignThefts, characters } from "@/lib/db/schema";
import { CodedHttpError } from "@/lib/api/http-error";
import { getStashMap, hydrateCharacterData, lockStashEntryForGive, type StashMap } from "@/lib/db/queries/stash";
import {
  findOwnCharacter,
  lockCharacters,
  mergeCharacterData,
  requireInCampaign,
  requireLockedOwn,
  dbNowMs,
  type Conn,
  type LockedCharacter,
  type OwnInCampaign,
  type Tx,
} from "@/lib/db/queries/character-actions";
import { dataOf } from "@/lib/character/raw-data";
import { planPlayerGive } from "@/lib/character/player-give";
import { stealableItems, type StealableItem } from "@/lib/character/steal-items";
import { startingGearLocked } from "@/lib/character/starting-gear";
import { heldStashId } from "@/lib/stash/holdings";
import { CharacterDataSchema, StealStateSchema, type CharacterData, type StealItem, type StealState } from "@/lib/schemas/character";
import {
  bagExpired,
  bagMsLeft,
  bagOpenMinutes,
  canSteal,
  resolveSteal,
  stealBonus,
  stealDc,
  stealSkill,
  stealStateAt,
  STEAL_DIE,
  THEFT_LOG_KEEP,
  type StealRoll,
  type StealStep,
} from "@/lib/domain/steal";
import type { StealRules } from "@/systems/types";

// Stealing from companions. A character's owner tries, once per long
// rest: first a roll to open a companion's bag unnoticed, then, with the bag
// open, a roll to take one thing out of it. A failed roll, a theft, or
// closing the dialog with the bag open (stealClose) spends the try (the
// thief's `stealing`, which only this file, a long rest and the DM change).
// An opened bag stays open for the rules' bagOpenMinutes after the roll that
// opened it (`openedAt`, the database's clock); after that it counts as a
// spent try, and the next open, take or close writes it so (under the
// thief's row lock). A bag opened before the time limit has no `openedAt`
// and counts as expired. Every roll goes in campaign_thefts: the DM's log, and the
// target's "someone tried" for a failed one. An active quest item can be
// stolen like anything else in the bag (an archived one cannot): it moves as
// a give of it would, into the thief's active quest items, and its stash
// entry's holder follows. The locks follow LOCK ORDER
// (character-actions.ts): the stash entry first, then the campaign, then both
// characters in id order. The campaign comes before the characters because
// the roll's line in campaign_thefts takes it too (its foreign key).
// Nothing can be stolen from a character the campaign's DM owns. The log
// keeps the newest THEFT_LOG_KEEP rolls per campaign, and the DM can clear it
// (clearTheftLog); either way a failed roll the target has not seen yet
// stays until the target has read it.

export type DieRoller = (sides: number) => number;

function parsed(data: unknown, stash: StashMap): CharacterData {
  return hydrateCharacterData(CharacterDataSchema.parse(dataOf(data)), stash);
}

function stateOf(data: unknown): StealState {
  return StealStateSchema.parse(dataOf(data).stealing);
}

export interface StealCompanion {
  id: number;
  name: string;
}

export interface StealBag {
  targetId: number;
  targetName: string;
  items: StealableItem[];
  /** How many minutes the bag stays open after the roll that opened it. */
  minutes: number;
  /** The milliseconds it has left when the view was read (relative, so no clock of the client's matters). */
  msLeft: number;
}

/** What the steal dialog shows the character's owner. */
export interface StealView {
  /** The try as it counts now: an open bag whose time ran out is a spent try (`done`). */
  state: StealState;
  /** The stored state is an open bag whose time ran out, not yet written as spent: a close writes it. */
  expired: boolean;
  /** The game has steal rules, the character is in a campaign, has the skill and has not spent its try. */
  canTry: boolean;
  companions: StealCompanion[];
  /** The bag the character got into, until its try is spent. */
  bag: StealBag | null;
  /** Failed tries against this character its owner has not marked as read. */
  noticed: number;
}

export interface StealResult {
  step: StealStep;
  roll: StealRoll;
  targetName: string;
  itemName?: string;
  /** A successful take whose thing could not be carried (the account's data budget): nothing moved. */
  carried?: boolean;
  view: StealView;
}

/** The characters of the campaign one may steal from: live, not the thief, not the DM's. */
async function companionsOf(conn: Conn, campaignId: number, dmUserId: string, thiefId: number): Promise<StealCompanion[]> {
  return conn
    .select({ id: characters.id, name: characters.name })
    .from(characters)
    .where(and(eq(characters.campaignId, campaignId), isNull(characters.deletedAt), ne(characters.id, thiefId), ne(characters.userId, dmUserId)))
    .orderBy(characters.name, characters.id);
}

async function unseenTries(conn: Conn, characterId: number): Promise<number> {
  const [row] = await conn
    .select({ n: sql<number>`count(*)::int` })
    .from(campaignThefts)
    .where(and(eq(campaignThefts.targetId, characterId), eq(campaignThefts.success, false), isNull(campaignThefts.targetSeenAt)));
  return row?.n ?? 0;
}

/**
 * The steal dialog's view of the user's character `id`, or null when it is
 * not the user's live character. The bag lists names only, and only while the
 * character has a bag open, its time has not run out and its try is not
 * spent. Read only: an expired bag shows as a spent try and is written so by
 * the next open, take or close.
 */
export async function getStealView(id: number, userId: string, steal: StealRules | null, conn: Conn = db): Promise<StealView | null> {
  const own = await findOwnCharacter(conn, id, userId);
  if (!own) return null;
  const minutes = bagOpenMinutes(steal);
  const now = await dbNowMs(conn);
  const stored = stateOf(own.data);
  const state = stealStateAt(stored, minutes, now);
  const expired = bagExpired(stored, minutes, now);
  const noticed = await unseenTries(conn, id);
  if (!steal || own.campaignId == null || own.dmUserId == null) return { state, expired, canTry: false, companions: [], bag: null, noticed };
  const stash = await getStashMap(own.campaignId, conn);
  const canTry = canSteal(parsed(own.data, stash), steal) && !state?.done;
  const companions = await companionsOf(conn, own.campaignId, own.dmUserId, id);
  let bag: StealBag | null = null;
  if (state?.opened && !state.done) {
    const target = companions.find((c) => c.id === state.targetId);
    if (target) {
      const [row] = await conn
        .select({ data: characters.data, raceClassLocked: characters.raceClassLocked })
        .from(characters)
        .where(eq(characters.id, target.id));
      if (row) {
        const items = stealableItems(parsed(row.data, stash), dataOf(row.data).inventory, startingGearLocked(row));
        bag = { targetId: target.id, targetName: target.name, items, minutes, msLeft: bagMsLeft(state.openedAt, minutes, now) };
      }
    }
  }
  return { state, expired, canTry, companions, bag, noticed };
}

/**
 * The thief and the target under row locks, in id order, checked again under
 * the locks. A target of another campaign is neither locked nor read.
 */
async function lockPair(
  tx: Tx,
  thiefId: number,
  userId: string,
  targetId: number,
  campaignId: number,
  dmUserId: string,
): Promise<{ thief: LockedCharacter; target: LockedCharacter }> {
  const locked = await lockCharacters(tx, [thiefId, targetId], campaignId);
  const thief = await requireLockedOwn(tx, locked, thiefId, userId, "stealNotInCampaign");
  const target = locked.get(targetId);
  if (targetId === thiefId || !target || target.userId === dmUserId) throw new CodedHttpError(400, "stealTargetInvalid");
  return { thief, target };
}

/**
 * Whether `targetId` is still a companion the thief may steal from: live, in
 * the campaign, not the thief, not the DM's.
 */
async function isCompanion(tx: Tx, targetId: number, thiefId: number, campaignId: number, dmUserId: string): Promise<boolean> {
  const [row] = await tx
    .select({ id: characters.id })
    .from(characters)
    .where(and(eq(characters.id, targetId), eq(characters.campaignId, campaignId), isNull(characters.deletedAt), ne(characters.id, thiefId), ne(characters.userId, dmUserId)));
  return !!row;
}

/** The user's character in a live campaign, before any lock. */
async function thiefInCampaign(tx: Tx, thiefId: number, userId: string): Promise<OwnInCampaign> {
  return requireInCampaign(await findOwnCharacter(tx, thiefId, userId), "stealNotInCampaign");
}

function assertCanTry(data: CharacterData, state: StealState, steal: StealRules): void {
  if (!canSteal(data, steal)) throw new CodedHttpError(409, "stealNoSkill", { skill: steal.skill, min: Math.max(1, steal.minSkill) });
  if (state?.done) throw new CodedHttpError(409, "stealUsed");
}

/** What a roll's transaction returns when it found the bag's time run out: it wrote the spent try, and the caller answers 409 stealUsed. */
const EXPIRED = { expired: true } as const;

/**
 * An open bag whose time ran out, written as a spent try under the thief's
 * row lock (LOCK ORDER: the campaign, then the row). `spent` says whether it
 * wrote; `state` is the state found under the lock.
 */
async function spendIfExpired(tx: Tx, thiefId: number, userId: string, campaignId: number, minutes: number): Promise<{ spent: boolean; state: StealState }> {
  const thief = (await lockCharacters(tx, [thiefId], campaignId)).get(thiefId);
  if (!thief || thief.userId !== userId) return { spent: false, state: null };
  const state = stateOf(thief.data);
  if (!state || !bagExpired(state, minutes, await dbNowMs(tx))) return { spent: false, state };
  await writeState(tx, thiefId, { ...state, done: true });
  return { spent: true, state };
}

/**
 * The try's state. Never refused for the data budget: in a take it is written
 * after the move's savepoint, and a refusal would roll back the spent try and
 * the log, so the roll could be made again.
 */
async function writeState(tx: Tx, id: number, state: NonNullable<StealState>): Promise<void> {
  await mergeCharacterData(tx, id, { stealing: state }, { budget: false });
}

async function logRoll(
  tx: Tx,
  entry: { campaignId: number; thiefId: number; targetId: number; step: StealStep; itemName?: string; roll: StealRoll; dc: number; carried?: boolean },
): Promise<void> {
  const { roll } = entry;
  await tx.insert(campaignThefts).values({
    campaignId: entry.campaignId,
    thiefId: entry.thiefId,
    targetId: entry.targetId,
    step: entry.step,
    itemName: entry.itemName?.slice(0, 200) ?? null,
    natural: roll.natural,
    skill: roll.skill,
    bonus: roll.bonus,
    total: roll.total,
    dc: entry.dc,
    success: roll.success,
    carried: entry.carried ?? true,
  });
  await trimTheftLog(tx, entry.campaignId);
}

/** The rolls a trim or a clear of the log keeps whatever their age: a failed roll its target has not seen. */
const unseenFailure = sql`(NOT ${campaignThefts.success} AND ${campaignThefts.targetSeenAt} IS NULL)`;

/** The campaign's log down to its newest THEFT_LOG_KEEP rolls, and the failed rolls their targets have not seen. */
async function trimTheftLog(tx: Tx, campaignId: number): Promise<void> {
  await tx.execute(sql`
    DELETE FROM ${campaignThefts} WHERE ${campaignThefts.campaignId} = ${campaignId} AND NOT ${unseenFailure} AND ${campaignThefts.id} NOT IN (
      SELECT ${campaignThefts.id} FROM ${campaignThefts} WHERE ${campaignThefts.campaignId} = ${campaignId}
      ORDER BY ${campaignThefts.createdAt} DESC, ${campaignThefts.id} DESC LIMIT ${THEFT_LOG_KEEP}
    )`);
}

/**
 * The first roll: the user's character `thiefId` tries to open the bag of
 * `targetId` unnoticed. A success opens the bag (its names show); a failure
 * spends the try. Throws CodedHttpError: 404 notFound, 409
 * stealNotInCampaign, 400 stealTargetInvalid, 409 stealNoSkill, 409
 * stealUsed (also for a bag whose time ran out, which this writes as a spent
 * try), 409 stealBagOpen (a bag is already open: take from it). A bag
 * opened on a character that is no longer a companion (trashed, gone, the
 * DM's now, or the thief moved on) no longer counts, and a new one may open,
 * while its time lasts. A successful open stores `openedAt`, the database's
 * clock.
 */
export async function stealOpen(thiefId: number, userId: string, targetId: number, steal: StealRules, roll: DieRoller): Promise<StealResult> {
  const done = await db.transaction(async (tx) => {
    const { campaignId, dmUserId } = await thiefInCampaign(tx, thiefId, userId);
    const { thief, target } = await lockPair(tx, thiefId, userId, targetId, campaignId, dmUserId);
    const stash = await getStashMap(campaignId, tx);
    const thiefData = parsed(thief.data, stash);
    const state = stateOf(thief.data);
    const now = await dbNowMs(tx);
    if (state && bagExpired(state, bagOpenMinutes(steal), now)) {
      await writeState(tx, thiefId, { ...state, done: true });
      return EXPIRED;
    }
    assertCanTry(thiefData, state, steal);
    if (state?.opened && (await isCompanion(tx, state.targetId, thiefId, campaignId, dmUserId))) throw new CodedHttpError(409, "stealBagOpen");
    const dc = stealDc(parsed(target.data, stash), steal);
    const result = resolveSteal(roll(STEAL_DIE), stealSkill(thiefData, steal), stealBonus(thiefData, steal), dc);
    await writeState(
      tx,
      thiefId,
      result.success ? { targetId, opened: true, done: false, openedAt: new Date(now).toISOString() } : { targetId, opened: false, done: true },
    );
    await logRoll(tx, { campaignId, thiefId, targetId, step: "open", roll: result, dc });
    return { roll: result, targetName: target.name };
  });
  if ("expired" in done) throw new CodedHttpError(409, "stealUsed");
  const view = await getStealView(thiefId, userId, steal);
  if (!view) throw new CodedHttpError(404, "notFound");
  return { step: "open", ...done, view };
}

/**
 * The second roll: with a bag open, the thief tries to take `item` out of it.
 * The try is spent either way. A success moves the thing as a give from the
 * target would (a pack row goes whole, an active quest item lands in the
 * thief's active quest items); when the thief's account is then
 * over its data budget, nothing moves and the result says so (`carried`
 * false), so the roll is not taken again. Throws CodedHttpError: 404
 * notFound, 409 stealNotInCampaign, 409 stealBagClosed, 409 stealUsed (also
 * once the bag's time ran out: the spent try is written, nothing is rolled
 * and nothing moves), 400 stealTargetInvalid, 409 stealNoSkill, 404
 * itemNotHeld (before any roll; also for a free pick, and for starting gear
 * while the target's race and class step is open). The time is checked by
 * the database's clock under the row locks, so a take that waited for a lock
 * past the limit is refused too.
 */
export async function stealTake(thiefId: number, userId: string, item: StealItem, steal: StealRules, roll: DieRoller): Promise<StealResult> {
  const minutes = bagOpenMinutes(steal);
  const done = await db.transaction(async (tx) => {
    const { campaignId, dmUserId, data } = await thiefInCampaign(tx, thiefId, userId);
    const before = stateOf(data);
    if (before?.done) throw new CodedHttpError(409, "stealUsed");
    if (!before?.opened) throw new CodedHttpError(409, "stealBagClosed");
    if (bagExpired(before, minutes, await dbNowMs(tx))) {
      // No stash entry to lock: only the thief's row is written.
      const { spent, state } = await spendIfExpired(tx, thiefId, userId, campaignId, minutes);
      if (spent) return EXPIRED;
      throw new CodedHttpError(409, state?.opened ? "stealUsed" : "stealBagClosed");
    }
    const targetId = before.targetId;

    const [targetBefore] = await tx
      .select({ data: characters.data })
      .from(characters)
      .where(and(eq(characters.id, targetId), eq(characters.campaignId, campaignId)));
    // Only an active quest item may be taken, so only the active list names its entry.
    const stashId = targetBefore ? heldStashId(dataOf(targetBefore.data), item, true) : undefined;
    // Held, an entry cannot be deleted (deleteStashEntry) until this commits.
    if (stashId !== undefined && item.kind !== "inventory" && !(await lockStashEntryForGive(tx, campaignId, item.kind, stashId))) {
      throw new CodedHttpError(404, "itemNotHeld");
    }

    const { thief, target } = await lockPair(tx, thiefId, userId, targetId, campaignId, dmUserId);
    const state = stateOf(thief.data);
    const stash = await getStashMap(campaignId, tx);
    const thiefData = parsed(thief.data, stash);
    assertCanTry(thiefData, state, steal);
    if (!state?.opened || state.targetId !== targetId) throw new CodedHttpError(409, "stealBagClosed");
    if (bagExpired(state, minutes, await dbNowMs(tx))) {
      await writeState(tx, thiefId, { ...state, done: true });
      return EXPIRED;
    }

    const plan = planPlayerGive(target.data, thief.data, item, { activeOnly: true });
    // A row that moved under another stash entry than the one locked: the
    // sheet changed between the read and the lock.
    if (!plan || (plan.stashId !== undefined && plan.stashId !== stashId)) throw new CodedHttpError(404, "itemNotHeld");
    // Starting gear is not in the bag while the target's race and class step
    // is open (startingGearLocked): a take that names it finds nothing, and
    // the try is not spent.
    if (plan.startingGear && startingGearLocked(target)) throw new CodedHttpError(404, "itemNotHeld");
    // A free pick is never in the bag either (stealableItems).
    if (plan.freePick) throw new CodedHttpError(404, "itemNotHeld");

    const targetData = parsed(target.data, stash);
    // The log and the answer name the row that moves, as the target's pack
    // or the stash names it now: a pack row is named by its id alone, and a
    // held row's name in the request is the client's.
    const itemName =
      item.kind === "inventory"
        ? (plan.packName ?? "")
        : ((item.kind === "quest" ? targetData.questItems : targetData.dmEquipment).find((r) =>
            plan.stashId !== undefined ? r.stashId === plan.stashId : r.name === item.name,
          )?.name ?? item.name);
    const dc = stealDc(targetData, steal);
    const result = resolveSteal(roll(STEAL_DIE), stealSkill(thiefData, steal), stealBonus(thiefData, steal), dc);
    let carried = true;
    if (result.success) {
      try {
        // A savepoint: over the budget, the move alone is undone and the
        // spent try and the log stay.
        await tx.transaction(async (sp) => {
          await mergeCharacterData(sp, targetId, plan.from);
          await mergeCharacterData(sp, thiefId, plan.to);
        });
      } catch (e) {
        if (!(e instanceof CodedHttpError && e.code === "accountOverBudget")) throw e;
        carried = false;
      }
    }
    await writeState(tx, thiefId, { ...state, done: true });
    await logRoll(tx, { campaignId, thiefId, targetId, step: "take", itemName, roll: result, dc, carried: result.success ? carried : true });
    return { roll: result, targetName: target.name, itemName, carried: result.success ? carried : undefined };
  });
  if ("expired" in done) throw new CodedHttpError(409, "stealUsed");
  const view = await getStealView(thiefId, userId, steal);
  if (!view) throw new CodedHttpError(404, "notFound");
  return { step: "take", ...done, view };
}

/** What a close answers: the dialog's view after it. */
export interface StealCloseResult {
  view: StealView;
}

/**
 * The thief closed the steal dialog with a bag open: the try ends there, as
 * if spent by a roll, and does not come back until the next long rest.
 * Nothing is rolled, nothing moves, and nothing is logged: the DM's log
 * already has the successful open, and no take after it means nothing was
 * taken. A no-op (still the view) when no bag counts as open, which is
 * exactly when the view shows none: no bag, the try already spent, the
 * thief in no campaign, or a bag on a character that is no longer a
 * companion (stealOpen lets a new bag open then, so closing must not spend
 * the try). A bag whose time ran out is written as a spent try, whoever its
 * target is now: the dialog sends a close when the view says so (`expired`),
 * so the state converges. Only the thief's row is locked, after the campaign (LOCK ORDER);
 * a take locks the same row, so of a take and a close at once exactly one
 * spends the try and the other finds it spent (409 stealUsed for the take,
 * a no-op for the close). Throws CodedHttpError 404 notFound when the
 * character is not the user's live character.
 */
export async function stealClose(thiefId: number, userId: string, steal: StealRules | null): Promise<StealCloseResult> {
  await db.transaction(async (tx) => {
    const own = await findOwnCharacter(tx, thiefId, userId);
    if (!own) throw new CodedHttpError(404, "notFound");
    const { campaignId, dmUserId } = own;
    const before = stateOf(own.data);
    if (!before?.opened || before.done || campaignId == null || dmUserId == null) return;
    const thief = (await lockCharacters(tx, [thiefId], campaignId)).get(thiefId);
    // Moved, trashed or handed over meanwhile: no bag of this campaign is open for the user.
    if (!thief || thief.userId !== userId) return;
    const state = stateOf(thief.data);
    if (!state?.opened || state.done) return;
    const expired = bagExpired(state, bagOpenMinutes(steal), await dbNowMs(tx));
    if (!expired && !(await isCompanion(tx, state.targetId, thiefId, campaignId, dmUserId))) return;
    await writeState(tx, thiefId, { ...state, done: true });
  });
  const view = await getStealView(thiefId, userId, steal);
  if (!view) throw new CodedHttpError(404, "notFound");
  return { view };
}

/** The owner has read that someone tried to steal from the character. False when it is not the user's. */
export async function markTheftTriesSeen(id: number, userId: string): Promise<boolean> {
  const [own] = await db
    .select({ id: characters.id })
    .from(characters)
    .where(and(eq(characters.id, id), eq(characters.userId, userId), isNull(characters.deletedAt)));
  if (!own) return false;
  await db
    .update(campaignThefts)
    .set({ targetSeenAt: new Date() })
    .where(and(eq(campaignThefts.targetId, id), eq(campaignThefts.success, false), isNull(campaignThefts.targetSeenAt)));
  return true;
}

/** One roll in the DM's log. */
export interface TheftLogEntry {
  id: number;
  at: string;
  thief: string;
  target: string;
  step: StealStep;
  itemName: string | null;
  natural: number;
  skill: number;
  bonus: number;
  total: number;
  dc: number;
  success: boolean;
  carried: boolean;
}

export { THEFT_LOG_KEEP };
/** The rolls the DM's log shows: all it keeps, failed rolls the target has not seen included while they are among the newest. */
export const THEFT_LOG_LIMIT = THEFT_LOG_KEEP;

/** The campaign's latest rolls, newest first, for its DM; null when the user is not its DM. */
export async function getCampaignThefts(campaignId: number, dmUserId: string): Promise<TheftLogEntry[] | null> {
  const [campaign] = await db
    .select({ id: campaigns.id })
    .from(campaigns)
    .where(and(eq(campaigns.id, campaignId), eq(campaigns.userId, dmUserId), isNull(campaigns.deletedAt)));
  if (!campaign) return null;
  const rows = await db.execute(sql`
    SELECT t.id, t.created_at, th.name AS thief, tg.name AS target, t.step, t.item_name,
      t.natural, t.skill, t.bonus, t.total, t.dc, t.success, t.carried
    FROM campaign_thefts t
    JOIN characters th ON th.id = t.thief_id
    JOIN characters tg ON tg.id = t.target_id
    WHERE t.campaign_id = ${campaignId}
    ORDER BY t.created_at DESC, t.id DESC
    LIMIT ${THEFT_LOG_LIMIT}
  `);
  return Array.from(rows).map((r) => ({
    id: r.id as number,
    at: new Date(r.created_at as string).toISOString(),
    thief: r.thief as string,
    target: r.target as string,
    step: r.step as StealStep,
    itemName: (r.item_name as string | null) ?? null,
    natural: r.natural as number,
    skill: r.skill as number,
    bonus: r.bonus as number,
    total: r.total as number,
    dc: r.dc as number,
    success: r.success as boolean,
    carried: r.carried as boolean,
  }));
}

/**
 * The DM clears the campaign's theft log: every roll goes but a failed
 * one its target has not seen yet, which stays until the target has read it.
 * The number of rolls removed and kept, or null when the user is not its DM.
 */
export async function clearTheftLog(campaignId: number, dmUserId: string): Promise<{ removed: number; kept: number } | null> {
  return db.transaction(async (tx) => {
    const [campaign] = await tx
      .select({ id: campaigns.id })
      .from(campaigns)
      .where(and(eq(campaigns.id, campaignId), eq(campaigns.userId, dmUserId), isNull(campaigns.deletedAt)));
    if (!campaign) return null;
    const removed = await tx
      .delete(campaignThefts)
      .where(and(eq(campaignThefts.campaignId, campaignId), sql`NOT ${unseenFailure}`))
      .returning({ id: campaignThefts.id });
    const [{ kept }] = await tx.select({ kept: sql<number>`count(*)::int` }).from(campaignThefts).where(eq(campaignThefts.campaignId, campaignId));
    return { removed: removed.length, kept };
  });
}
