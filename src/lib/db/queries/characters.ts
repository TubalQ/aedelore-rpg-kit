import { eq, ne, and, or, inArray, isNull, sql, type SQL, type AnyColumn } from "drizzle-orm";
import { removeUploadsLeftBy } from "@/lib/uploads/cleanup";
import { characterStashIds, getStashEntries, getStashEntryMaps, heldDmEquipment, hydrateCharacterData, lockStashEntryForGive, resolveStashId, stashEquipmentMaxHp } from "@/lib/db/queries/stash";
import { db } from "@/lib/db/client";
import { characters, campaigns, campaignPlayers } from "@/lib/db/schema";
import { CharacterDataSchema, DmEquipmentSchema, PotionCountsSchema } from "@/lib/schemas/character";
import { LOCK_STEPS, type CharacterData, type LockStep } from "@/lib/schemas/character";
import {
  CAPPED_BY,
  DM_ENDPOINT_KEYS,
  DM_HELD_KEYS,
  DM_IN_CAMPAIGN_KEYS,
  DM_OWNED_KEYS,
  NOT_ON_A_NEW_SHEET,
  PER_KEY_MAPS,
  keysLockedBy,
  type PerKeyMap,
} from "@/lib/schemas/character-policy";
import { getKind } from "./system-data";
import { assertWithinBudget } from "@/lib/api/data-budget";
import { dbNowMs, mergeCharacterData, type Tx } from "./character-actions";
import { dataOf, isRow, rowsOf, type Row } from "@/lib/character/raw-data";
import { withRowIds, withStoredRowIds } from "@/lib/character/row-id";
import { DM_COPY_SUFFIX, holdsEntry, keepHeldQuestItems, takeBackPatch, type HeldEntry, type HeldKind } from "@/lib/stash/holdings";
import { isCampaignNameConflict, isNameTakenInCampaign } from "./character-names";
import { deepEqual, mergeAgainstBase } from "@/lib/domain/character-patch";
import { aboveMax, capGroupsAtMax, mergeBounds, type AboveMax } from "@/lib/domain/rules";
import { EQUIPPED_KEYS, keepBackedBonuses } from "@/lib/domain/equipped-bonuses";
import { checkWornItems, type WearRefusal } from "@/lib/domain/wear-slots";
import { clampVoidCorruption, gmTakesOverAt, type VoidStageData } from "@/lib/domain/void-corruption";
import { retiredChoice, type RetiredChoice } from "@/lib/domain/retired-choice";
import { arcanaAboveClass, classChangeFill, computeStartingEquipment, goldForNewChoice, type Choice, type StartingGear } from "@/lib/domain/starting-data";
import { OWNED_GEAR_KEYS, freeGearGrowth, ownedGearGrowth, ownedGearOf, type OwnedGearChange } from "@/lib/character/owned-gear";
import { gearForNewChoice } from "@/lib/character/starting-gear";
import { restResetsStealTry } from "@/lib/character/rest-text";
import { bagOpenMinutes } from "@/lib/domain/steal";
import { capGearHp, capHeldGearHp, type HeldGearMax } from "@/lib/character/gear-hp";
import { computeUsePotion, getPotions, potionCountsKept, potionViolation, startingPotions, type PotionData, type PotionUseRefusal, type PotionViolation, type PotionsDefinition } from "@/lib/domain/potions";
import { computeRest, type ClassTransforms, type RestChange, type RestKind, type RestRefusal } from "@/lib/domain/rest";
import type { DieRoller } from "@/lib/domain/dice";
import type { RulesDefinition } from "@/systems/types";
import { loadRules } from "@/systems/load";

/**
 * XP cost per attribute/skill point, read LIVE from the active system's
 * `attributes` kind (DB-backed, editable in /system-admin). Server-side query
 * code can't rely on the per-request SystemProvider holder, so it reads the
 * kind directly; `?? 10` guards a DB row that predates the field.
 */
async function getXpPerPoint(): Promise<number> {
  const attrs = (await getKind("attributes")) as { xpPerPoint?: number } | null;
  return attrs?.xpPerPoint ?? 10;
}


// ---------------------------------------------------------------------------
// Atomic JSONB building blocks (rule 11). Every expression reads the row being
// updated, never a snapshot taken earlier in the request.
// ---------------------------------------------------------------------------

type StatMap = "attributes" | "skills";

/** The record with its pack rows given the stored ids they lack (withStoredRowIds). */
function withStoredInventoryIds(rec: Record<string, unknown>, stored: unknown): Record<string, unknown> {
  return "inventory" in rec ? { ...rec, inventory: withStoredRowIds(rec.inventory, stored) } : rec;
}

/**
 * `data` with the given entries of the per-key maps (the key policy's
 * PER_KEY_MAPS) overwritten, the map's other entries kept. A stored map that
 * is no object (broken data) starts from {}. Only updateCharacter needs it: a
 * save without a base writes without a row lock, and the kernel's callers
 * build their patch under one (mergeCharacterData).
 */
export function mergeKeyMaps(base: SQL, maps: Partial<Record<PerKeyMap, Row>>): SQL {
  let expr = base;
  for (const map of PER_KEY_MAPS) {
    const values = maps[map];
    if (!values || Object.keys(values).length === 0) continue;
    const stored = sql`${characters.data}->${map}`;
    expr = sql`jsonb_set(${expr}, ${`{${map}}`}::text[], (case when jsonb_typeof(${stored}) = 'object' then ${stored} else '{}'::jsonb end) || ${JSON.stringify(values)}::jsonb)`;
  }
  return expr;
}

/** `data` with the given map keys incremented by their deltas, never below 0. */
function incrementStatMaps(base: SQL, deltas: Partial<Record<StatMap, Record<string, number>>>): SQL {
  let expr = base;
  for (const map of ["attributes", "skills"] as const) {
    const values = deltas[map];
    if (!values || Object.keys(values).length === 0) continue;
    // Make sure the parent object exists: jsonb_set does nothing on a missing parent.
    expr = sql`jsonb_set(${expr}, ${`{${map}}`}::text[], coalesce(${characters.data}->${map}, '{}'::jsonb))`;
    for (const [name, delta] of Object.entries(values)) {
      expr = sql`jsonb_set(${expr}, ARRAY[${map}, ${name}]::text[], to_jsonb(greatest(0, coalesce((${characters.data}->${map}->>${name})::int, 0) + ${delta}::int)))`;
    }
  }
  return expr;
}

const dataOrEmpty = (): SQL => sql`coalesce(${characters.data}, '{}'::jsonb)`;

/**
 * Join condition for the character's campaign while it is live. A campaign in
 * the trash holds no characters: the player
 * can leave, join another campaign and unlock steps. Restoring the campaign
 * brings back the characters that still point at it.
 */
const liveCampaign = () => and(eq(characters.campaignId, campaigns.id), isNull(campaigns.deletedAt));

/** The character row as its owner sees it: a trashed campaign reads as none. */
function withLiveCampaign<T extends { campaignId: number | null }>(row: T, liveCampaignId: number | null): T {
  return row.campaignId === liveCampaignId ? row : { ...row, campaignId: liveCampaignId };
}

/**
 * Stored data in canonical shape (tolerant parse) with the campaign stash's
 * content overlaid on held items/equipment, as every response returns it.
 * Only the stash entries the sheet holds are read, through `conn` (the
 * transaction, when it runs in one).
 */
async function withParsedData<T extends { data: unknown; campaignId: number | null }>(
  row: T,
  conn: typeof db | Tx = db,
): Promise<T & { data: CharacterData }> {
  const data = CharacterDataSchema.parse(row.data ?? {});
  if (row.campaignId == null) return { ...row, data };
  const stash = await getStashEntries(row.campaignId, characterStashIds(data), conn);
  return { ...row, data: hydrateCharacterData(data, stash) };
}

export async function getCharactersByUser(userId: string) {
  // Left-join kampanjnamnet så listan kan visa var karaktären hör hemma.
  const rows = await db
    .select({ character: characters, campaignName: campaigns.name, liveCampaignId: campaigns.id })
    .from(characters)
    .leftJoin(campaigns, liveCampaign())
    .where(and(eq(characters.userId, userId), isNull(characters.deletedAt)));
  const live = rows.map((r) => ({ ...withLiveCampaign(r.character, r.liveCampaignId), campaignName: r.campaignName }));
  const parsed = live.map((c) => ({ ...c, data: CharacterDataSchema.parse(c.data ?? {}) }));
  // One read for every campaign, of the entries its characters hold (withParsedData).
  const wanted = new Map<number, number[]>();
  for (const c of parsed) {
    if (c.campaignId != null) wanted.set(c.campaignId, [...(wanted.get(c.campaignId) ?? []), ...characterStashIds(c.data)]);
  }
  const maps = await getStashEntryMaps(wanted);
  return parsed.map((c) => {
    const stash = c.campaignId != null ? maps.get(c.campaignId) : undefined;
    return stash ? { ...c, data: hydrateCharacterData(c.data, stash) } : c;
  });
}

export async function getCharacterById(id: number, userId: string) {
  const rows = await db
    .select({ character: characters, liveCampaignId: campaigns.id })
    .from(characters)
    .leftJoin(campaigns, liveCampaign())
    .where(
      and(
        eq(characters.id, id),
        eq(characters.userId, userId),
        isNull(characters.deletedAt),
      ),
    );
  const row = rows[0];
  return row ? withLiveCampaign(row.character, row.liveCampaignId) : null;
}

// Läsning för en "viewer": ägaren ELLER kampanjens DM. Returnerar karaktären med
// flaggan viewerIsDm (true = DM som inte äger karaktären) för DM-läget på bladet.
export async function getCharacterForViewer(id: number, userId: string) {
  const rows = await db
    .select({ character: characters, campaignOwnerId: campaigns.userId, liveCampaignId: campaigns.id })
    .from(characters)
    // A trashed campaign no longer grants its DM access to the players' characters.
    .leftJoin(campaigns, liveCampaign())
    .where(and(eq(characters.id, id), isNull(characters.deletedAt)));
  const row = rows[0];
  if (!row) return null;
  const isOwner = row.character.userId === userId;
  const isDm = row.campaignOwnerId != null && row.campaignOwnerId === userId;
  if (!isOwner && !isDm) return null;
  // viewerRunsCampaign: the viewer is the campaign's DM, also of their own
  // character, so the sheet knows who may change Worthiness there.
  return withParsedData({ ...withLiveCampaign(row.character, row.liveCampaignId), viewerIsDm: isDm && !isOwner, viewerRunsCampaign: isDm });
}

/**
 * A character may only be attached to a campaign the user is actually part of:
 * its DM (owner) or a joined player. Without this check, any authenticated
 * user could POST/PUT an arbitrary `campaignId` and pin their character to a
 * campaign they don't belong to. Returns true for null (no campaign = always OK).
 */
async function userCanAttachToCampaign(
  campaignId: number | null,
  userId: string,
): Promise<boolean> {
  if (campaignId === null) return true;
  const asOwner = await db
    .select({ id: campaigns.id })
    .from(campaigns)
    .where(
      and(
        eq(campaigns.id, campaignId),
        eq(campaigns.userId, userId),
        isNull(campaigns.deletedAt),
        // A ready campaign has no characters.
        isNull(campaigns.catalogStatus),
      ),
    )
    .limit(1);
  if (asOwner.length > 0) return true;
  // A member, of a campaign that is not in the trash.
  const asPlayer = await db
    .select({ campaignId: campaignPlayers.campaignId })
    .from(campaignPlayers)
    .innerJoin(campaigns, eq(campaigns.id, campaignPlayers.campaignId))
    .where(
      and(
        eq(campaignPlayers.campaignId, campaignId),
        eq(campaignPlayers.userId, userId),
        isNull(campaigns.deletedAt),
      ),
    )
    .limit(1);
  return asPlayer.length > 0;
}

export async function createCharacter(
  userId: string,
  name: string,
  campaignId: number | null,
  /** The new sheet's data on top of the defaults (the wizard's, built by the route). */
  initialData: Record<string, unknown> = {},
): Promise<typeof characters.$inferSelect | null | "name_taken" | "one_per_campaign"> {
  // Reject attaching to a campaign the user isn't a member/owner of.
  if (!(await userCanAttachToCampaign(campaignId, userId))) return null;
  if (campaignId !== null && (await isNameTakenInCampaign(db, campaignId, name))) return "name_taken";
  const defaultData: CharacterData = CharacterDataSchema.parse({});
  // What a player may write on their own sheet, as in updateCharacter: no DM
  // equipment, no quest items (the DM hands those out), and an equipped copy's
  // bonuses only from DM equipment, of which a new sheet has none.
  const own: Record<string, unknown> = { ...initialData };
  for (const key of NOT_ON_A_NEW_SHEET) delete own[key];
  // Its gear's HP at most at its max (capGearHp), as a save stores it.
  const startData: Row = capGearHp({ ...defaultData, ...(EQUIPPED_KEYS.some((key) => key in own) ? keepBackedBonuses(own, []) : own) });
  // A pack the new sheet starts with is stored with row ids.
  startData.inventory = withRowIds(startData.inventory);
  try {
    return await db.transaction(async (tx) => {
      if (campaignId !== null) {
        // One character per player in a campaign, also when it is created
        // straight into the campaign. Under the campaign lock, like
        // join, so two requests at once cannot both pass the check.
        await tx.execute(sql`SELECT id FROM campaigns WHERE id = ${campaignId} FOR UPDATE`);
        if (await playerHasAnotherCharacterIn(tx, campaignId, userId, 0)) return "one_per_campaign" as const;
      }
      const rows = await tx
        .insert(characters)
        .values({
          userId,
          name,
          campaignId,
          data: startData,
        })
        .returning();
      // The new sheet counts against its owner's data budget (data-budget.ts).
      await assertWithinBudget(tx, userId);
      return rows[0];
    });
  } catch (err) {
    if (isCampaignNameConflict(err)) return "name_taken";
    throw err;
  }
}

export type UpdateCharacterResult =
  | {
      ok: true;
      character: typeof characters.$inferSelect & { data: CharacterData };
      /** Keys not written: changed by someone else since the save's base. */
      conflicts: string[];
    }
  | { ok: false; reason: "not_found" | "campaign_change" | "one_per_campaign" | "rename_dm_only" }
  | { ok: false; reason: "dm_in_campaign"; field: (typeof DM_IN_CAMPAIGN_KEYS)[number] }
  | { ok: false; reason: "name_taken"; name: string }
  | ({ ok: false } & PotionViolation)
  | ({ ok: false; reason: "value_above_max" } & AboveMax)
  | ({ ok: false; reason: "owned_gear_changed" | "free_gear_changed" } & OwnedGearChange)
  | { ok: false; reason: "retired_choice"; refused: RetiredChoice }
  | ({ ok: false } & WearRefusal);

// Who writes which key is the key policy's (schemas/character-policy.ts):
// DM_OWNED_KEYS only the campaign's DM, DM_ENDPOINT_KEYS no save at all (only
// their DM endpoint, which counts on the stored value and checks it against
// the live game data), DM_HELD_KEYS handed out by the DM, DM_IN_CAMPAIGN_KEYS
// only the DM inside a campaign.

/** The column of each lock step. */
const LOCK_COLUMN = {
  raceClass: "raceClassLocked",
  attributes: "attributesLocked",
  abilities: "abilitiesLocked",
} as const satisfies Record<LockStep, keyof typeof characters.$inferSelect>;

/** The keys a new race or class writes with its starting gear (gearForNewChoice). */
const CHOICE_GEAR_KEYS = [...EQUIPPED_KEYS, "inventory", "transformState"] as const;

/**
 * The starting gear a save puts on, after its merge: the route's
 * (`given`) while the save still sets the race and class, else the new
 * choice's when the save changes the stored race or class and sends no gear
 * of its own (a PUT of the class alone, the MCP). A save that sends its gear
 * with the choice (the sheet's race-class section, which ran
 * gearForNewChoice itself) is written as it is: the merge keeps the choice
 * and its gear together (the key policy's choice groups). Null otherwise.
 */
function choiceGear(patch: Readonly<Record<string, unknown>>, before: CharacterData, given: StartingGear | undefined): StartingGear | null {
  if (given) return "class" in patch && "race" in patch ? given : null;
  const next = choiceAfter(patch, before);
  if (next.class === before.class && next.race === before.race) return null;
  if (CHOICE_GEAR_KEYS.some((key) => key in patch)) return null;
  return computeStartingEquipment(next.class, next.race);
}

/** The race and class a save stores: what it sends, else what is stored. */
function choiceAfter(patch: Readonly<Record<string, unknown>>, before: Choice): Choice {
  return {
    race: "race" in patch ? CharacterDataSchema.shape.race.parse(patch.race) : before.race,
    class: "class" in patch ? CharacterDataSchema.shape.class.parse(patch.class) : before.class,
  };
}

/** The keys that hold DM equipment and its worn copies, whose HP a save holds at its max. */
const HELD_HP_KEYS = ["equippedArmor", "equippedShield", "dmEquipment"] as const;

/**
 * Where the max HP of the held DM equipment comes from in a save: the
 * DM equipment held after it (the save's, when it sends the list) with the
 * content of the character's campaign stash (heldDmEquipment, as
 * dmUpdateEquipmentHp caps it), and the worn copies stored under the lock.
 * Outside a campaign there is no stash: the held rows are the source.
 */
async function heldGearMax(locked: { data: unknown; campaignId: number | null }, patch: Readonly<Row>, conn: Tx): Promise<HeldGearMax> {
  const stored = CharacterDataSchema.parse(dataOf(locked.data));
  const held = "dmEquipment" in patch ? CharacterDataSchema.shape.dmEquipment.parse(patch.dmEquipment) : stored.dmEquipment;
  const sent = HELD_HP_KEYS.flatMap((key) => rowsOf(patch, key)).map((r) => r.stashId);
  const shield = isRow(patch.equippedShield) ? [patch.equippedShield.stashId] : [];
  const ids = [...characterStashIds(stored), ...held.map((e) => e.stashId), ...sent, ...shield].filter((id): id is number => typeof id === "number");
  const stash = locked.campaignId == null ? new Map() : await getStashEntries(locked.campaignId, ids, conn);
  return {
    held: held.map((e) => heldDmEquipment(e, stash)),
    stashMax: (stashId) => stashEquipmentMaxHp(stash, stashId),
    stored,
  };
}

export async function updateCharacter(
  id: number,
  userId: string,
  updates: {
    name?: string;
    /** Already validated with sanitizeDataPatch (see the PUT route). */
    data?: Record<string, unknown>;
    campaignId?: number | null;
    /**
     * What each changed key was when the caller started changing it. With a
     * base, the save is merged against the stored value (mergeAgainstBase).
     */
    base?: Record<string, unknown>;
    /** What a failed save of these keys sent (mergeAgainstBase): it may have landed. */
    tried?: Record<string, unknown>;
    /** The potions, when the data holds `potions`: a count may not go above its cap. The live ones when not given. */
    potions?: PotionsDefinition;
    /** The live rules: a number merged with a change made meanwhile stays within them. */
    rules?: RulesDefinition;
    /**
     * The starting gear of the race and class the data sets (the race-class
     * route): worn in place of what is, with the starting gear held taken
     * back and bought gear put in the pack (gearForNewChoice), against the
     * row under its lock, also when the choice stays. Not applied when the
     * save no longer sets the race and class (the step was locked
     * meanwhile). Without it, a save that changes the stored race or class
     * and sends no gear gets the new choice's starting gear the same way.
     */
    newChoiceGear?: StartingGear;
  },
): Promise<UpdateCharacterResult> {
  // Auktorisering: ägaren ELLER kampanjens DM får uppdatera. DM (som inte är ägare)
  // kringgår lås - får redigera låsta sektioner på spelarens vägnar.
  const [existing] = await db
    .select({
      ownerId: characters.userId,
      // The live campaign: a character in a trashed one is free to move.
      campaignId: campaigns.id,
      campaignOwnerId: campaigns.userId,
      raceClassLocked: characters.raceClassLocked,
      attributesLocked: characters.attributesLocked,
      abilitiesLocked: characters.abilitiesLocked,
      data: characters.data,
      name: characters.name,
    })
    .from(characters)
    .leftJoin(campaigns, and(eq(characters.campaignId, campaigns.id), isNull(campaigns.deletedAt)))
    .where(and(eq(characters.id, id), isNull(characters.deletedAt)));
  if (!existing) return { ok: false, reason: "not_found" };
  const isOwner = existing.ownerId === userId;
  const isDm = existing.campaignOwnerId != null && existing.campaignOwnerId === userId;
  if (!isOwner && !isDm) return { ok: false, reason: "not_found" };
  const bypassLocks = isDm && !isOwner;

  if (updates.campaignId !== undefined && updates.campaignId !== existing.campaignId) {
    // Once in a campaign the character leaves only through the leave endpoint.
    // Otherwise a player could detach, unlock steps the DM locked, edit, and
    // attach again (the DM's locks only bind while campaignId is set).
    if (existing.campaignId != null) return { ok: false, reason: "campaign_change" };
    // Reject moving the character into a campaign the caller isn't part of.
    if (!(await userCanAttachToCampaign(updates.campaignId, userId))) {
      return { ok: false, reason: "not_found" };
    }
    // One character per player in a campaign.
    if (updates.campaignId !== null && (await playerHasAnotherCharacterIn(db, updates.campaignId, userId, id))) {
      return { ok: false, reason: "one_per_campaign" };
    }
  }

  // Inside a campaign only the DM renames a character. What is shared with one
  // character is keyed by its id, and a rename moves
  // nothing, but names stored before ids that no single character had (see
  // drizzle/0012) still match by name: a player taking such a name would see
  // what was shared under it. The schema trims the name, so an older name
  // stored with surrounding spaces sent back as it reads is no rename.
  if (updates.name !== undefined && updates.name !== existing.name.trim() && existing.campaignId != null && !isDm) {
    return { ok: false, reason: "rename_dm_only" };
  }

  // Entering a campaign, or a new name inside one: the name must be free there.
  const campaignAfter = updates.campaignId !== undefined ? updates.campaignId : existing.campaignId;
  const nameAfter = updates.name ?? existing.name;
  const entersOrRenames = (updates.campaignId !== undefined && updates.campaignId !== existing.campaignId) || updates.name !== undefined;
  if (campaignAfter != null && entersOrRenames && (await isNameTakenInCampaign(db, campaignAfter, nameAfter, id))) {
    return { ok: false, reason: "name_taken", name: nameAfter };
  }

  let patch: Record<string, unknown> = { ...(updates.data ?? {}) };
  for (const key of DM_ENDPOINT_KEYS) delete patch[key];
  // In a campaign only the DM changes Worthiness, as with the Void, and
  // the potion counts (a drink goes through the Use button, usePotion); the
  // owner's own save of a new value is refused, outside a campaign the owner
  // keeps it. The value it already has is no change and goes through, and a
  // map is compared per entry: a map sent in part changes only what it holds.
  // A new race or class may set each potion to the starting count of the
  // class the save stores while the race and class step is open to the
  // caller: the sheet's choice, when it changes the stored race or class,
  // and the race-class route, which resets the potions with the starting
  // gear also when the choice stays. A save that resends the stored race
  // and class is no new choice and gets no starting counts.
  if (existing.campaignId != null && !isDm) {
    const storedData = dataOf(existing.data);
    for (const key of DM_IN_CAMPAIGN_KEYS) {
      if (!(key in patch)) continue;
      if (key === "potions") {
        const before = CharacterDataSchema.pick({ race: true, class: true }).parse(storedData);
        const after = choiceAfter(patch, before);
        const newChoice = after.race !== before.race || after.class !== before.class || (updates.newChoiceGear !== undefined && "class" in patch && "race" in patch);
        const choiceOpen = newChoice && !existing.raceClassLocked;
        const start = choiceOpen ? startingPotions(after.class, updates.potions?.potions ?? getPotions()) : null;
        if (!potionCountsKept(PotionCountsSchema.parse(patch.potions), CharacterDataSchema.shape.potions.parse(storedData.potions), start)) {
          return { ok: false, reason: "dm_in_campaign", field: key };
        }
      } else if (!deepEqual(patch[key], CharacterDataSchema.shape[key].parse(storedData[key]))) {
        return { ok: false, reason: "dm_in_campaign", field: key };
      }
    }
  }
  // A locked step's keys (the key policy's lock) are left out of the owner's
  // save. The locks follow the sheet's steps: skills are edited in the
  // attributes step, so the attributes lock holds them.
  for (const step of LOCK_STEPS) {
    if (bypassLocks || !existing[LOCK_COLUMN[step]]) continue;
    for (const key of keysLockedBy(step)) delete patch[key];
  }
  if (!isDm) {
    for (const key of DM_OWNED_KEYS) delete patch[key];
    // The same goes for the bonuses of an equipped copy: they are the
    // DM equipment's, never what the save says.
    if (EQUIPPED_KEYS.some((key) => key in patch)) {
      const view = await withParsedData({ data: existing.data, campaignId: existing.campaignId });
      patch = keepBackedBonuses(patch, view.data.dmEquipment);
    }
  }
  // Quest items are handed out by the DM; the player only archives and
  // restores them (see keepHeldQuestItems). Checked in write(), against the
  // row under its lock: a DM taking an item back meanwhile is then seen.
  const keepsQuestItems = !isDm && DM_HELD_KEYS.some((key) => key in patch);
  // What is worn is checked against the DM equipment the character holds and
  // the limit per sort (checkWornItems), for everyone, the DM too: the sheet's
  // wear button stops at the limit, and a save from the API (MCP) must too.
  const checksWorn = "wornItems" in patch;
  // A potion count may not go above its cap, nor rise for a potion the class
  // the save stores does not have, and HP or arcana not above its max,
  // nor a max below them (aboveMax), for the owner and the DM alike.
  // Checked in write(), after the merge, against the row under its lock.
  const checksPotions = "potions" in patch;
  const checksMax = Object.entries(CAPPED_BY).some(([key, maxKey]) => key in patch || maxKey in patch);
  const potionList = updates.potions?.potions ?? getPotions();
  // A new class sets what the save leaves out of the keys the class
  // decides (classChangeFill), against the class stored under the lock; the
  // spells only while the step that holds them is open to the caller. A new
  // race or class puts on its starting gear in place of the old (choiceGear).
  const changesChoice = "class" in patch || "race" in patch;
  const spellsWritable = bypassLocks || !existing.abilitiesLocked;
  const replacesGear = updates.newChoiceGear !== undefined && "class" in patch && "race" in patch;
  // Owned gear is never made by a sheet save, the owner's or the
  // DM's, and free picks only where the sheet picks freely: checked in
  // write(), after the merge, against the row under its lock (ownedGearGrowth,
  // freeGearGrowth). The gear a new race or class gets from the server
  // (choiceGear) is the server's own and not checked.
  const sendsGear = OWNED_GEAR_KEYS.some((key) => key in patch);
  // A retired class or religion is kept by a character that has it,
  // never taken up by a change: checked in write(), after the merge (which
  // may drop a class changed meanwhile), against the row under its lock.
  const changesReligion = "religion" in patch;
  // Held DM equipment: a worn copy, and the row it was given as, at
  // most at the max the sheet shows it, which a save never changes
  // (capHeldGearHp). Read against the row under its lock.
  const capsHeldHp = HELD_HP_KEYS.some((key) => key in patch);

  type Written = { rows: (typeof characters.$inferSelect)[]; conflicts: string[] };
  type Refusal =
    | WearRefusal
    | PotionViolation
    | ({ reason: "value_above_max" } & AboveMax)
    | ({ reason: "owned_gear_changed" | "free_gear_changed" } & OwnedGearChange)
    | { reason: "retired_choice"; refused: RetiredChoice };
  const write = async (conn: Tx): Promise<Written | "one_per_campaign" | Refusal> => {
    let conflicts: string[] = [];
    let heldMax: HeldGearMax | null = null;
    const capHp = (r: Row): Row => (heldMax ? capHeldGearHp(capGearHp(r), heldMax) : capGearHp(r));
    // Locks in the order of LOCK ORDER (character-actions.ts): the campaign
    // first, then the character's row, as join does.
    const entering = updates.campaignId != null && updates.campaignId !== existing.campaignId ? updates.campaignId : null;
    if (entering !== null) {
      await conn.execute(sql`SELECT id FROM campaigns WHERE id = ${entering} FOR UPDATE`);
      // One character per player, again under the lock: another save or a
      // create into the same campaign may have passed the check above too.
      if (await playerHasAnotherCharacterIn(conn, entering, userId, id)) return "one_per_campaign";
    }
    // A player's quest item lists, a worn list, potions, HP or arcana and a
    // save with a base are all checked against the stored value, read under a
    // row lock so nothing changes between the check and the write.
    if (keepsQuestItems || checksWorn || checksPotions || checksMax || changesChoice || changesReligion || replacesGear || sendsGear || capsHeldHp || (updates.base && Object.keys(patch).length > 0)) {
      const [locked] = await conn
        .select({ data: characters.data, campaignId: characters.campaignId, raceClassLocked: characters.raceClassLocked })
        .from(characters)
        .where(eq(characters.id, id))
        .for("update");
      if (locked && keepsQuestItems) {
        const kept = keepHeldQuestItems(dataOf(locked.data), patch);
        if (kept.dropped > 0) {
          console.warn(`[characters] ${kept.dropped} quest item(s) the character does not hold were dropped from a player's save (character ${id})`);
        }
        patch = kept.patch;
      }
      if (locked && capsHeldHp) heldMax = await heldGearMax(locked, patch, conn);
      // The base comparison is with the data as the caller sees it (parsed,
      // with stash content), since that is what the base was taken from. The
      // worn check reads the DM equipment from the same view.
      const view = locked && (updates.base || checksWorn) ? await withParsedData(locked, conn) : null;
      if (view && updates.base && Object.keys(patch).length > 0) {
        const bounds = updates.rules ? mergeBounds(updates.rules, potionList) : undefined;
        // Pack rows sent without the ids the server gave them (a tab of the
        // previous code version, or one loaded before every row had an id)
        // take the stored ids of the rows they equal: the save, its base and
        // what a failed save of it tried. A save that landed with its answer
        // lost, or a base nobody changed since, then compares equal to what is
        // stored instead of coming back as a conflict, and an unchanged row
        // keeps its id.
        // All four sides are also compared with their gear HP held at its
        // max (capGearHp), as a save stores it: a save that landed capped
        // with its answer lost then equals what it tried, and a base with a
        // stored value above its max (from before the cap) equals the store.
        // The ids are matched after the cap, so a capped row finds its id.
        const storedNow = capHp(view.data as Record<string, unknown>);
        const storedInventory = storedNow.inventory;
        const base = withStoredInventoryIds(capHp(updates.base), storedInventory);
        const tried = updates.tried && withStoredInventoryIds(capHp(updates.tried), storedInventory);
        patch = withStoredInventoryIds(capHp(patch), storedInventory);
        const merged = mergeAgainstBase(storedNow, patch, base, tried, bounds);
        patch = merged.patch;
        conflicts = merged.conflicts;
      }
      // After the merge: a class it left out (changed meanwhile) is no change.
      const before = locked && (changesChoice || replacesGear) ? (view?.data ?? CharacterDataSchema.parse(dataOf(locked.data))) : null;
      // A change into a retired class or religion is refused; one the
      // character already has goes through (retiredChoice).
      if (locked && ("class" in patch || "religion" in patch)) {
        const stored = before ?? view?.data ?? CharacterDataSchema.parse(dataOf(locked.data));
        const after = {
          class: choiceAfter(patch, stored).class,
          religion: "religion" in patch ? CharacterDataSchema.shape.religion.parse(patch.religion) : stored.religion,
        };
        const refused = retiredChoice(after, { class: stored.class, religion: stored.religion });
        if (refused) return { reason: "retired_choice", refused };
      }
      if (before && "class" in patch) patch = { ...patch, ...classChangeFill(patch, before.class, spellsWritable) };
      // A new race or class changes the gold by the difference in starting
      // gold, against the gold (and what is still owed) stored under the
      // lock, when the save sends no gold of its own (one that does is
      // checked as any gold is).
      const purse = before && !("gold" in patch) ? goldForNewChoice(before, choiceAfter(patch, before)) : null;
      if (purse !== null) patch = { ...patch, ...purse };
      const nextGear = before ? choiceGear(patch, before, replacesGear ? updates.newChoiceGear : undefined) : null;
      if (before && nextGear) {
        const gear = gearForNewChoice(before, rowsOf(dataOf(locked?.data), "inventory"), nextGear);
        if (gear) patch = { ...patch, ...gear };
      }
      // The owned gear the save sends (what the merge kept of it), against the
      // stored row: moved, taken away or its text changed, never more of it
      // or relabeled. A save that changes the race or class with the gear the
      // sheet worked out for it (gearForNewChoice) may give the starting set
      // held back for the new choice's. Free picks may move as they like,
      // but more of them only where the sheet picks freely (outside a
      // campaign, the race and class step open, the DM), as its pickers do.
      if (locked && sendsGear && !nextGear && OWNED_GEAR_KEYS.some((key) => key in patch)) {
        const storedRaw = dataOf(locked.data);
        const next = before ? choiceAfter(patch, before) : null;
        const newChoice = before !== null && next !== null && (next.class !== before.class || next.race !== before.race);
        const newSet = newChoice ? computeStartingEquipment(next.class, next.race) : null;
        const storedGear = ownedGearOf(storedRaw);
        const savedGear = ownedGearOf({ ...storedRaw, ...patch });
        const grown = ownedGearGrowth(storedGear, savedGear, newSet);
        if (grown) return { reason: "owned_gear_changed", ...grown };
        const picksFreely = existing.campaignId == null || isDm || !locked.raceClassLocked;
        const conjured = picksFreely ? null : freeGearGrowth(storedGear, savedGear);
        if (conjured) return { reason: "free_gear_changed", ...conjured };
      }
      const checksMaxNow = checksMax || Object.entries(CAPPED_BY).some(([key, maxKey]) => key in patch || maxKey in patch);
      // After the merge, which already stopped a number merged with a change
      // made meanwhile at its cap or max: a potion count the save raises past
      // its cap or for a potion its class does not have (the class the save
      // stores: a new one in the same save counts), HP or arcana above its
      // max, or a max below them, is refused. A value no higher than the
      // stored one goes through, so a cap lowered or a class changed since
      // never blocks the other potions or a step down. A transform or
      // its revert is written as one: its HP stops at the max it writes
      // instead (capGroupsAtMax), so a refusal never splits it.
      const storedData = locked && (checksPotions || checksMaxNow) ? (before ?? view?.data ?? CharacterDataSchema.parse(dataOf(locked.data))) : null;
      if (storedData && isRow(patch.potions)) {
        const cls = "class" in patch ? (typeof patch.class === "string" ? patch.class : null) : storedData.class;
        const refused = potionViolation(patch.potions, storedData.potions, potionList, cls);
        if (refused) return refused;
      }
      if (storedData && checksMaxNow) {
        // A new class without arcana stores none, also when the save
        // sends some: the max it stores is the new class's (classChangeFill).
        const overClass = before ? arcanaAboveClass(patch, before.class) : null;
        if (overClass) return { reason: "value_above_max", ...overClass };
        patch = capGroupsAtMax(patch, storedData);
        const over = aboveMax(patch, storedData);
        if (over) return { reason: "value_above_max", ...over };
      }
      // After the merge: a worn list that changed meanwhile is a conflict
      // and not written, so there is nothing to check.
      if (view && "wornItems" in patch) {
        const after = CharacterDataSchema.shape.wornItems.parse(patch.wornItems);
        const checked = checkWornItems(view.data.dmEquipment, view.data.wornItems, after);
        if ("reason" in checked) return checked;
        // A reference to DM equipment the character no longer holds (taken
        // back while the save waited) is dropped, so the rest of the save
        // goes through.
        if (checked.dropped > 0) {
          console.warn(`[characters] ${checked.dropped} worn reference(s) to DM equipment the character does not hold were dropped from a save (character ${id})`);
          patch = { ...patch, wornItems: checked.worn };
        }
      }
    }

    // Worn armor and the shield at most at their max HP, and a pack row's
    // `ref.hp` at most at the catalog piece's: held there silently, as the
    // sheet writes these lists whole (capGearHp). After the merge and the
    // owned-gear check, which count pieces and never read their HP.
    // Held DM equipment at the max the sheet shows it (capHeldGearHp).
    if (OWNED_GEAR_KEYS.some((key) => key in patch) || "dmEquipment" in patch) patch = capHp(patch);

    // Every pack row is stored with a row id: one the save brings
    // without (an older tab, the MCP), or that another row in it already has,
    // gets a fresh one here, after the merge, so the answer is what is stored.
    if ("inventory" in patch) patch = { ...patch, inventory: withRowIds(patch.inventory) };

    const setClause: Record<string, unknown> = { updatedAt: new Date() };
    if (updates.name !== undefined) setClause.name = updates.name;
    if (updates.campaignId !== undefined) setClause.campaignId = updates.campaignId;
    // Entering a campaign: steps already locked are the DM's to open from now
    // on, as when the character comes in through the invite (joinCampaign).
    if (entering !== null) {
      setClause.locksDmHeld = sql`${characters.locksDmHeld} or ${characters.raceClassLocked} or ${characters.attributesLocked} or ${characters.abilitiesLocked}`;
    }

    // The per-key maps (attributes, skills, potions) merge per entry IN SQL,
    // against the row being updated, so a concurrent XP spend, purchase or DM
    // edit to another entry is never overwritten by a stale snapshot (rule
    // 11). Everything else merges per top-level key.
    const maps: Partial<Record<PerKeyMap, Row>> = {};
    const rest: Row = { ...patch };
    for (const map of PER_KEY_MAPS) {
      const values = patch[map];
      if (!isRow(values)) continue;
      maps[map] = values;
      delete rest[map];
    }
    if (Object.keys(patch).length > 0) {
      let expr = mergeKeyMaps(dataOrEmpty(), maps);
      if (Object.keys(rest).length > 0) {
        expr = sql`${expr} || ${JSON.stringify(rest)}::jsonb`;
      }
      setClause.data = expr;
    }

    // Entering a campaign: under the campaign lock, and only while the
    // user is still its DM or a player in it (a leave may have landed since
    // the check above).
    const stillAllowed =
      entering === null
        ? sql`true`
        : sql`exists (select 1 from campaigns c where c.id = ${entering} and c.deleted_at is null and c.catalog_status is null and (c.user_id = ${userId}
            or exists (select 1 from campaign_players cp where cp.campaign_id = c.id and cp.user_id = ${userId})))`;
    // The data budget (data-budget.ts): a save that makes the row bigger is
    // checked against the owner's budget, and refused there it is rolled back.
    // The row's size before is read under its lock, so it is the one the
    // update replaces.
    const writesData = setClause.data !== undefined;
    const [prior] = writesData
      ? await conn.select({ bytes: characters.dataBytes }).from(characters).where(eq(characters.id, id)).for("update")
      : [];
    const rows = await conn
      .update(characters)
      .set(setClause)
      .where(and(eq(characters.id, id), isNull(characters.deletedAt), stillAllowed))
      .returning();
    if (writesData && rows[0] && (rows[0].dataBytes ?? 0) > (prior?.bytes ?? 0)) await assertWithinBudget(conn, existing.ownerId);
    return { rows, conflicts };
  };

  let out: Written | "one_per_campaign" | Refusal;
  try {
    // Always one transaction: a refusal by the data budget comes after the update.
    out = await db.transaction((tx) => write(tx));
  } catch (err) {
    if (isCampaignNameConflict(err)) return { ok: false, reason: "name_taken", name: nameAfter };
    throw err;
  }
  if (out === "one_per_campaign") return { ok: false, reason: "one_per_campaign" };
  if ("reason" in out) return { ok: false, ...out };

  const [row] = out.rows;
  // The response reads the campaign the same way GET does: a trashed one as
  // none (a raw campaignId leaked here while GET said null).
  const liveId = updates.campaignId !== undefined ? updates.campaignId : existing.campaignId;
  return row
    ? { ok: true, character: await withParsedData(withLiveCampaign(row, liveId)), conflicts: out.conflicts }
    : { ok: false, reason: "not_found" };
}

export async function softDeleteCharacter(id: number, userId: string) {
  const rows = await db
    .update(characters)
    .set({ deletedAt: new Date(), updatedAt: new Date() })
    .where(
      and(
        eq(characters.id, id),
        eq(characters.userId, userId),
        isNull(characters.deletedAt),
      ),
    )
    .returning();
  return rows[0] ?? null;
}

export async function getDeletedCharacters(userId: string) {
  return db
    .select()
    .from(characters)
    .where(and(eq(characters.userId, userId), sql`${characters.deletedAt} IS NOT NULL`));
}

/**
 * Brings a character back from the trash, into its campaign. When another
 * character in that campaign has taken its name meanwhile, it comes back
 * outside the campaign (`detachedFromCampaign`), so the two never share a
 * name; the player can then join a campaign with it.
 */
/**
 * A player has one character per campaign (the party list, the player view
 * and the visibility filter all assume it). A restored character whose player
 * attached another one meanwhile comes back outside the campaign. The DM's own
 * characters in their own campaign are not limited.
 */
export async function playerHasAnotherCharacterIn(
  conn: typeof db | Tx,
  campaignId: number,
  userId: string,
  exceptId: number,
): Promise<boolean> {
  const [hit] = await conn
    .select({ id: characters.id })
    .from(characters)
    .innerJoin(campaigns, eq(campaigns.id, characters.campaignId))
    .where(
      and(
        eq(characters.campaignId, campaignId),
        eq(characters.userId, userId),
        ne(characters.id, exceptId),
        isNull(characters.deletedAt),
        ne(campaigns.userId, userId),
      ),
    )
    .limit(1);
  return hit !== undefined;
}

export async function restoreCharacter(
  id: number,
  userId: string,
): Promise<(typeof characters.$inferSelect & { detachedFromCampaign: boolean }) | null> {
  return db.transaction(async (tx) => {
    const trashedWhere = and(eq(characters.id, id), eq(characters.userId, userId), sql`${characters.deletedAt} IS NOT NULL`);
    // Same lock order as joinCampaign and updateCharacter: the campaign first,
    // then the character. Without the campaign lock a restore and a PUT that
    // moves another character into the campaign could both pass the
    // one-character-per-campaign check.
    const [peek] = await tx.select({ campaignId: characters.campaignId }).from(characters).where(trashedWhere);
    if (!peek) return null;
    if (peek.campaignId != null) {
      await tx.execute(sql`SELECT id FROM campaigns WHERE id = ${peek.campaignId} FOR UPDATE`);
    }
    const [trashed] = await tx
      .select({ name: characters.name, campaignId: characters.campaignId })
      .from(characters)
      .where(trashedWhere)
      .for("update");
    if (!trashed) return null;
    // The trashed row's campaign cannot change while it is in the trash; a
    // differing value means a concurrent write, so the check is redone safely
    // by detaching rather than restoring into an unlocked campaign.
    if (trashed.campaignId !== peek.campaignId) {
      const [row] = await tx
        .update(characters)
        .set({ deletedAt: null, updatedAt: new Date(), campaignId: null })
        .where(eq(characters.id, id))
        .returning();
      return row ? { ...row, detachedFromCampaign: trashed.campaignId != null } : null;
    }
    const detach =
      trashed.campaignId != null &&
      ((await isNameTakenInCampaign(tx, trashed.campaignId, trashed.name, id)) ||
        (await playerHasAnotherCharacterIn(tx, trashed.campaignId, userId, id)));
    const [row] = await tx
      .update(characters)
      .set({ deletedAt: null, updatedAt: new Date(), ...(detach ? { campaignId: null } : {}) })
      .where(eq(characters.id, id))
      .returning();
    return row ? { ...row, detachedFromCampaign: detach } : null;
  });
}

/**
 * Deletes a character in the trash for good, by hand or by the trash purge,
 * and then its portrait file when no other row refers to it.
 */
export async function permanentDeleteCharacter(id: number, userId: string) {
  const rows = await db
    .delete(characters)
    .where(
      and(
        eq(characters.id, id),
        eq(characters.userId, userId),
        sql`${characters.deletedAt} IS NOT NULL`,
      ),
    )
    .returning();
  await removeUploadsLeftBy(rows.map((r) => r.data));
  return rows[0] ?? null;
}

/**
 * Checks the stored character before a step closes and throws to refuse the
 * lock (the creation check, lib/api/creation-lock.ts). Runs under the row
 * lock, so the character cannot change between the check and the lock.
 */
export type LockGuard = (current: typeof characters.$inferSelect) => void;

export async function lockCharacterStep(
  id: number,
  userId: string,
  step: LockStep,
  locked: boolean,
  guard?: LockGuard,
) {
  const field = LOCK_COLUMN[step];

  const rows = await db.transaction(async (tx) => {
    const owned = and(eq(characters.id, id), eq(characters.userId, userId), isNull(characters.deletedAt));
    const [current] = await tx.select().from(characters).where(owned).for("update");
    if (!current) return [];
    // A step that is already locked is left as it is, unchecked.
    if (locked && guard && !current[field]) guard(current);
    return tx
      .update(characters)
      .set({
        [field]: locked,
        // A lock set in a campaign is the DM's to lift, also after leaving.
        ...(locked ? { locksDmHeld: sql`${characters.locksDmHeld} or ${characters.campaignId} is not null` } : {}),
        updatedAt: new Date(),
      })
      .where(owned)
      .returning();
  });

  const row = rows[0];
  if (!row) return null;
  if (row.campaignId == null) return row;
  // Same reading as GET: a trashed campaign holds no characters.
  const [live] = await db
    .select({ id: campaigns.id })
    .from(campaigns)
    .where(and(eq(campaigns.id, row.campaignId), isNull(campaigns.deletedAt)));
  return withLiveCampaign(row, live?.id ?? null);
}

/**
 * Spend XP to raise attributes/skills past the creation cap. Applies the given
 * deltas and deducts pointsAdded * XP_PER_POINT from available XP, atomically.
 * This is the *only* path that may raise attributes after they are locked -
 * the normal update path strips locked attribute/skill changes. No field goes
 * above the rules block's cap for XP (maxPointsPerFieldViaXp); null when
 * the XP or the cap stops it (the route says which).
 */
export async function spendXp(
  id: number,
  userId: string,
  deltas: {
    attributes?: Record<string, number | undefined>;
    skills?: Record<string, number | undefined>;
  },
) {
  const positive = (m?: Record<string, number | undefined>): Record<string, number> =>
    Object.fromEntries(
      Object.entries(m ?? {}).filter(([, v]) => typeof v === "number" && v > 0),
    ) as Record<string, number>;
  const attrDeltas = positive(deltas.attributes);
  const skillDeltas = positive(deltas.skills);

  const pointsToAdd =
    Object.values(attrDeltas).reduce((s, v) => s + v, 0) +
    Object.values(skillDeltas).reduce((s, v) => s + v, 0);
  if (pointsToAdd < 1) return null;

  const cost = pointsToAdd * (await getXpPerPoint());
  const cap = (await loadRules()).maxPointsPerFieldViaXp;
  // Checked on the row being updated, like the XP: a raise meanwhile counts.
  const underCap = [
    ...Object.entries(attrDeltas).map(([name, delta]) => ["attributes", name, delta] as const),
    ...Object.entries(skillDeltas).map(([name, delta]) => ["skills", name, delta] as const),
  ].map(([map, name, delta]) => sql`coalesce((${characters.data}->${map}->>${name})::int, 0) + ${delta}::int <= ${cap}`);

  // One statement: the affordability check, the XP charge and the stat
  // increments all apply to the current row, so two quick spends can neither
  // both pass the check nor overwrite each other's increments.
  const rows = await db
    .update(characters)
    .set({
      data: incrementStatMaps(dataOrEmpty(), { attributes: attrDeltas, skills: skillDeltas }),
      xpSpent: sql`${characters.xpSpent} + ${cost}`,
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(characters.id, id),
        eq(characters.userId, userId),
        isNull(characters.deletedAt),
        sql`${characters.xp} - ${characters.xpSpent} >= ${cost}`,
        ...underCap,
      ),
    )
    .returning();

  return rows[0] ?? null;
}

// ---------------------------------------------------------------------------
// DM character control (verifies campaign ownership, not character ownership)
// ---------------------------------------------------------------------------

/**
 * An unlocked check that the DM may act on the character, before a give finds
 * or creates a stash entry for it. Every write checks it again under the row
 * lock (lockDmCharacterData, dmOwnsCharacter).
 */
async function verifyDmOwnsCharacter(
  characterId: number,
  dmUserId: string,
  campaignId: number,
) {
  // Bind the action to the campaign in the URL: the character must live in
  // *this* campaign AND that campaign must be owned by the caller. Without the
  // `camp.id = campaignId` clause a DM who owns campaigns A and B could act on a
  // B-character through the /campaigns/A/... route.
  const rows = await db.execute(sql`
    SELECT c.id, c.data, c.xp, c.xp_spent
    FROM characters c
    JOIN campaigns camp ON c.campaign_id = camp.id
    WHERE c.id = ${characterId}
      AND camp.id = ${campaignId}
      AND camp.user_id = ${dmUserId}
      AND c.deleted_at IS NULL
      AND camp.deleted_at IS NULL
  `);
  const row = Array.from(rows)[0];
  return row ?? null;
}

type CharacterRow = typeof characters.$inferSelect;

/**
 * Runs a DM control action on the character under its row lock, after
 * lockDmCharacterData found it in the DM's campaign: a player who leaves the
 * campaign while the action waits for the lock takes the character out of the
 * DM's reach, and nothing is written. Null when it is not the DM's to change.
 */
async function withDmCharacter<T>(
  characterId: number,
  dmUserId: string,
  campaignId: number,
  write: (tx: Tx, data: unknown) => Promise<T | null>,
): Promise<T | null> {
  return db.transaction(async (tx) => {
    const row = await lockDmCharacterData(tx, characterId, dmUserId, campaignId);
    return row ? write(tx, row.data) : null;
  });
}

export async function dmGiveXp(characterId: number, dmUserId: string, campaignId: number, amount: number): Promise<CharacterRow | null> {
  return withDmCharacter(characterId, dmUserId, campaignId, async (tx) => {
    const rows = await tx
      .update(characters)
      .set({ xp: sql`greatest(${characters.xp} + ${amount}, ${characters.xpSpent})`, updatedAt: new Date() })
      .where(eq(characters.id, characterId))
      .returning();
    return rows[0] ?? null;
  });
}

export async function dmResetXp(characterId: number, dmUserId: string, campaignId: number): Promise<CharacterRow | null> {
  return withDmCharacter(characterId, dmUserId, campaignId, async (tx) => {
    const rows = await tx
      .update(characters)
      .set({ xp: 0, xpSpent: 0, updatedAt: new Date() })
      .where(eq(characters.id, characterId))
      .returning();
    return rows[0] ?? null;
  });
}

// ---------------------------------------------------------------------------
// Handing stash entries to characters and taking them back
// ---------------------------------------------------------------------------


const HELD_KEY: Record<HeldKind, "questItems" | "dmEquipment"> = { quest: "questItems", equipment: "dmEquipment" };

/**
 * Takes the entry back from the campaign's characters that hold it (all of
 * them, or one), under a row lock so a concurrent give or save cannot slip in
 * between the read and the write. Returns the ids of the characters it was
 * taken from.
 */
async function takeBackFromHolders(
  tx: Tx,
  campaignId: number,
  kind: HeldKind,
  entry: HeldEntry,
  scope: { only: number } | { except: number },
): Promise<number[]> {
  // A move also takes it from a character in the trash: restored, it would
  // otherwise hold what someone else now holds.
  const who =
    "only" in scope ? and(eq(characters.id, scope.only), isNull(characters.deletedAt)) : ne(characters.id, scope.except);
  const rows = await tx
    .select({ id: characters.id, data: characters.data })
    .from(characters)
    .where(and(eq(characters.campaignId, campaignId), who))
    .orderBy(characters.id)
    .for("update");

  const taken: number[] = [];
  for (const row of rows) {
    const patch = takeBackPatch(dataOf(row.data), kind, entry);
    if (!patch) continue;
    await tx
      .update(characters)
      .set({ data: sql`${characters.data} || ${JSON.stringify(patch)}::jsonb`, updatedAt: new Date() })
      .where(eq(characters.id, row.id));
    taken.push(row.id);
  }
  return taken;
}

/**
 * Gives a stash entry to one character. The entry is the one `value.stashId`
 * names, else the one with the name, else a new one made from `content`
 * (resolveStashId), all in one transaction. With `move`, everyone else in the
 * campaign who holds it loses it in the same transaction (handing it over);
 * without, the others keep theirs (sharing). Giving what the character
 * already holds changes nothing. Null, and nothing given, when the character
 * is gone or no longer in the DM's campaign once its row is locked, or the
 * entry was deleted after it was looked up: the character
 * would hold an entry that no longer exists. A hand-over that makes the row
 * bigger counts against the character's owner, as the DM's save of the sheet
 * does (data-budget.ts); refused, nothing is given and no entry is made.
 */
async function giveHeld(
  characterId: number,
  dmUserId: string,
  campaignId: number,
  kind: HeldKind,
  value: Record<string, unknown> & { name: string; stashId?: number },
  content: Record<string, unknown>,
  move: boolean,
) {
  const key = HELD_KEY[kind];
  return db.transaction(async (tx) => {
    const stashId = await resolveStashId(tx, campaignId, kind, content, value.stashId);
    if (!(await lockStashEntryForGive(tx, campaignId, kind, stashId))) return null;
    const entry: HeldEntry = { stashId, name: value.name };
    // Locks in the order of LOCK ORDER (character-actions.ts). A move writes
    // to the campaign's other characters as well: lock them and the target in
    // one go, in id order, before anything else.
    await tx
      .select({ id: characters.id })
      .from(characters)
      .where(move ? or(eq(characters.id, characterId), eq(characters.campaignId, campaignId)) : eq(characters.id, characterId))
      .orderBy(characters.id)
      .for("update");
    // Read under the lock: a player who left the campaign while this waited
    // for it took the character out of the DM's reach, and no one loses the
    // entry to it.
    const [target] = await tx
      .select({ data: characters.data, bytes: characters.dataBytes, ownerId: characters.userId })
      .from(characters)
      .where(and(eq(characters.id, characterId), dmOwnsCharacter(dmUserId, campaignId)));
    if (!target) return null;
    if (move) await takeBackFromHolders(tx, campaignId, kind, entry, { except: characterId });
    const data = dataOf(target.data);
    const list = Array.isArray(data[key]) ? (data[key] as unknown[]) : [];
    const patch = holdsEntry(data, kind, entry) ? {} : { [key]: [...list, { ...value, stashId }] };
    const [row] = await tx
      .update(characters)
      .set({ data: sql`${characters.data} || ${JSON.stringify(patch)}::jsonb`, updatedAt: new Date() })
      .where(eq(characters.id, characterId))
      .returning();
    if (row && (row.dataBytes ?? 0) > (target.bytes ?? 0)) await assertWithinBudget(tx, target.ownerId);
    return row ?? null;
  });
}

/** Result of taking an entry back from one character. */
export type TakeBackResult = { taken: true } | { taken: false; reason: "notFound" | "notHeld" };

async function takeBackHeld(
  characterId: number,
  dmUserId: string,
  campaignId: number,
  kind: HeldKind,
  entry: HeldEntry,
): Promise<TakeBackResult> {
  const taken = await withDmCharacter(characterId, dmUserId, campaignId, (tx) =>
    takeBackFromHolders(tx, campaignId, kind, entry, { only: characterId }),
  );
  if (!taken) return { taken: false, reason: "notFound" };
  return taken.length > 0 ? { taken: true } : { taken: false, reason: "notHeld" };
}

export async function dmGiveItem(
  characterId: number,
  dmUserId: string,
  campaignId: number,
  item: { name: string; description: string; sessionName?: string; stashId?: number },
  options: { move?: boolean } = {},
) {
  const char = await verifyDmOwnsCharacter(characterId, dmUserId, campaignId);
  if (!char) return null;
  // Everything handed to a character is a stash entry (found or created).
  return giveHeld(characterId, dmUserId, campaignId, "quest", item, { name: item.name, description: item.description }, options.move ?? false);
}

export async function dmRemoveItem(
  characterId: number,
  dmUserId: string,
  campaignId: number,
  item: HeldEntry,
): Promise<TakeBackResult> {
  return takeBackHeld(characterId, dmUserId, campaignId, "quest", item);
}

export async function dmGiveEquipment(
  characterId: number,
  dmUserId: string,
  campaignId: number,
  equipment: Record<string, unknown>,
  options: { move?: boolean } = {},
) {
  const char = await verifyDmOwnsCharacter(characterId, dmUserId, campaignId);
  if (!char) return null;
  // Everything handed to a character is a stash entry (found or created).
  const { sessionName: _sessionName, stashId: givenStashId, hp: _hp, ...content } = equipment;
  const name = typeof equipment.name === "string" ? equipment.name : "";
  const stashId = typeof givenStashId === "number" ? givenStashId : undefined;
  return giveHeld(characterId, dmUserId, campaignId, "equipment", { ...equipment, name, stashId }, content, options.move ?? false);
}

export async function dmRemoveEquipment(
  characterId: number,
  dmUserId: string,
  campaignId: number,
  equipment: HeldEntry,
): Promise<TakeBackResult> {
  return takeBackHeld(characterId, dmUserId, campaignId, "equipment", equipment);
}

export async function dmSetLocks(
  characterId: number,
  dmUserId: string,
  campaignId: number,
  locks: { raceClassLocked?: boolean; attributesLocked?: boolean; abilitiesLocked?: boolean },
): Promise<CharacterRow | null> {
  const update: Record<string, unknown> = { updatedAt: new Date() };
  if (locks.raceClassLocked !== undefined) update.raceClassLocked = locks.raceClassLocked;
  if (locks.attributesLocked !== undefined) update.attributesLocked = locks.attributesLocked;
  if (locks.abilitiesLocked !== undefined) update.abilitiesLocked = locks.abilitiesLocked;
  // The locks are the DM's while any step stays locked; with all three
  // open the player is free again. Each step: the new value, else the stored one.
  const step = (v: boolean | undefined, column: AnyColumn) => (v === undefined ? sql`${column}` : sql`${v}`);
  update.locksDmHeld = sql`${step(locks.raceClassLocked, characters.raceClassLocked)} or ${step(locks.attributesLocked, characters.attributesLocked)} or ${step(locks.abilitiesLocked, characters.abilitiesLocked)}`;

  return withDmCharacter(characterId, dmUserId, campaignId, async (tx) => {
    const rows = await tx.update(characters).set(update).where(eq(characters.id, characterId)).returning();
    return rows[0] ?? null;
  });
}

export async function dmUpdateHp(
  characterId: number,
  dmUserId: string,
  campaignId: number,
  change: { hp: number } | { delta: number },
): Promise<CharacterRow | null> {
  // Under a row lock, on the stored value: a delta from two quick clicks counts
  // twice, and a change the player made meanwhile is kept (live play).
  return withDmCharacter(characterId, dmUserId, campaignId, async (tx, data) => {
    const charData = dataOf(data);
    const maxHp = Number(charData.maxHp ?? 0) || 0;
    const current = Number(charData.hp ?? 0) || 0;
    const wanted = "delta" in change ? current + change.delta : change.hp;
    const patch = { hp: Math.max(0, Math.min(wanted, maxHp)) };
    const rows = await tx
      .update(characters)
      .set({ data: sql`${characters.data} || ${JSON.stringify(patch)}::jsonb`, updatedAt: new Date() })
      .where(eq(characters.id, characterId))
      .returning();
    return rows[0] ?? null;
  });
}

export type RestResult =
  | { ok: true; character: Awaited<ReturnType<typeof getCharacterForViewer>> & {}; changes: RestChange[]; stealReset: boolean }
  | { ok: false; reason: "not_found" | "no_rest" | "waiting" }
  | { ok: false; reason: "refused"; refusal: RestRefusal };

/**
 * What a long rest resets besides what the rules block gives back: the
 * try at stealing, and the DM's release, which the rest uses up.
 */
const LONG_REST_RESETS = { stealing: null, longRestReleasedIn: null } as const;

/**
 * A short or a long rest, by the character's owner or its campaign's
 * DM. Worked out on the stored row under a row lock, so a save at the same
 * time is neither lost nor pushes a value past its max; the HP dice are
 * rolled with `roll`. When the rules make the DM release the long rest, the
 * owner of a character in a campaign waits for it ("waiting")
 * and a long rest uses it up; the campaign's DM gives one at any time. A long
 * rest also gives back the character's try at stealing.
 */
export async function restCharacter(
  id: number,
  userId: string,
  kind: RestKind,
  game: { rules: RulesDefinition; transformsFor: (cls: string | null) => ClassTransforms },
  roll: DieRoller,
): Promise<RestResult> {
  const done = await db.transaction(async (tx) => {
    const [row] = await tx
      .select({ character: characters, campaignOwnerId: campaigns.userId, liveCampaignId: campaigns.id })
      .from(characters)
      .leftJoin(campaigns, liveCampaign())
      .where(and(eq(characters.id, id), isNull(characters.deletedAt)))
      .for("update", { of: characters });
    if (!row) return { ok: false, reason: "not_found" } as const;
    const isOwner = row.character.userId === userId;
    const isDm = row.campaignOwnerId != null && row.campaignOwnerId === userId;
    if (!isOwner && !isDm) return { ok: false, reason: "not_found" } as const;

    const data = CharacterDataSchema.parse(dataOf(row.character.data));
    if (!game.rules.rest) return { ok: false, reason: "no_rest" } as const;
    const waits =
      kind === "long" && game.rules.rest.dmReleasesLong === true && row.liveCampaignId != null && !isDm && data.longRestReleasedIn !== row.liveCampaignId;
    if (waits) return { ok: false, reason: "waiting" } as const;
    const outcome = computeRest(data, kind, game.rules, game.transformsFor(data.class), roll);
    if (!outcome) return { ok: false, reason: "no_rest" } as const;
    if (!outcome.ok) return { ok: false, reason: "refused", refusal: outcome.refusal } as const;
    const patch: Record<string, unknown> = kind === "long" ? { ...outcome.patch, ...LONG_REST_RESETS } : outcome.patch;
    // Never refused for the data budget: a rest writes a few numbers and
    // clears two keys, and an account over its budget may still rest.
    const saved = (await mergeCharacterData(tx, id, patch, { budget: false })) ?? row.character;
    const viewer = { viewerIsDm: isDm && !isOwner, viewerRunsCampaign: isDm };
    // The try at stealing it gave back, which the rules block's changes do
    // not list: one written as spent, or a bag whose time ran out by the
    // database's clock.
    const stealReset = restResetsStealTry(data, kind, bagOpenMinutes(game.rules.steal), await dbNowMs(tx));
    return { ok: true, row: { ...withLiveCampaign(saved, row.liveCampaignId), ...viewer }, changes: outcome.changes, stealReset } as const;
  });
  if (!done.ok) return done;
  // As GET returns it: the data in canonical shape, with the stash's content.
  return { ok: true, character: await withParsedData(done.row), changes: done.changes, stealReset: done.stealReset };
}

export type UsePotionResult =
  | { ok: true; character: Awaited<ReturnType<typeof getCharacterForViewer>> & {}; potion: PotionData; changes: RestChange[] }
  | { ok: false; reason: "not_found" | "unknown_potion" }
  | { ok: false; reason: "refused"; refusal: PotionUseRefusal; potion: PotionData };

/**
 * Drinking one potion from the sheet, by the character's owner or its
 * campaign's DM; no campaign is needed. Worked out on the stored row under a
 * row lock, as a rest is (computeUsePotion): one is taken from the count, and
 * the potion's HP roll (rolled with `roll`) and Arcana are added up to the
 * max. Refused for a potion the game does not list, none left, a character at
 * 0 HP or one in a form of its class.
 */
export async function usePotion(
  id: number,
  userId: string,
  potionId: string,
  game: { potions: readonly PotionData[]; transformsFor: (cls: string | null) => ClassTransforms },
  roll: DieRoller,
): Promise<UsePotionResult> {
  const potion = game.potions.find((p) => p.id === potionId);
  const done = await db.transaction(async (tx) => {
    const [row] = await tx
      .select({ character: characters, campaignOwnerId: campaigns.userId, liveCampaignId: campaigns.id })
      .from(characters)
      .leftJoin(campaigns, liveCampaign())
      .where(and(eq(characters.id, id), isNull(characters.deletedAt)))
      .for("update", { of: characters });
    if (!row) return { ok: false, reason: "not_found" } as const;
    const isOwner = row.character.userId === userId;
    const isDm = row.campaignOwnerId != null && row.campaignOwnerId === userId;
    if (!isOwner && !isDm) return { ok: false, reason: "not_found" } as const;
    if (!potion) return { ok: false, reason: "unknown_potion" } as const;

    const data = CharacterDataSchema.parse(dataOf(row.character.data));
    const outcome = computeUsePotion(data, potion, game.transformsFor(data.class), roll);
    if (!outcome.ok) return { ok: false, reason: "refused", refusal: outcome.refusal, potion } as const;
    // Never refused for the data budget, as a rest is not: a drink writes a
    // few numbers, and an account over its budget may still drink.
    const saved = (await mergeCharacterData(tx, id, outcome.patch, { budget: false })) ?? row.character;
    const viewer = { viewerIsDm: isDm && !isOwner, viewerRunsCampaign: isDm };
    return { ok: true, row: { ...withLiveCampaign(saved, row.liveCampaignId), ...viewer }, changes: outcome.changes } as const;
  });
  if (!done.ok) return done;
  if (!potion) return { ok: false, reason: "unknown_potion" };
  // As GET returns it: the data in canonical shape, with the stash's content.
  return { ok: true, character: await withParsedData(done.row), potion, changes: done.changes };
}

export type VoidCorruptionResult =
  | { ok: true; character: typeof characters.$inferSelect }
  | { ok: false; reason: "not_found" | "final_stage" };

/**
 * The character's data under a row lock, when it is in the campaign and the
 * user is that campaign's DM. The DM check runs under the lock, in the same
 * query: a player who leaves the campaign while this waits for the lock takes
 * the character out of the DM's reach (the lock re-reads the row's campaign
 * once it is free).
 */
async function lockDmCharacterData(tx: Tx, characterId: number, dmUserId: string, campaignId: number): Promise<{ data: unknown } | undefined> {
  const [row] = await tx
    .select({ data: characters.data })
    .from(characters)
    .where(and(eq(characters.id, characterId), dmOwnsCharacter(dmUserId, campaignId)))
    .for("update");
  return row;
}

/** The character row is a live one in the campaign, and the user is that campaign's DM. */
function dmOwnsCharacter(dmUserId: string, campaignId: number): SQL | undefined {
  return and(
    eq(characters.campaignId, campaignId),
    isNull(characters.deletedAt),
    sql`exists (select 1 from campaigns camp where camp.id = ${campaignId} and camp.user_id = ${dmUserId} and camp.deleted_at is null)`,
  );
}

async function writeVoidCorruption(tx: Tx, characterId: number, step: number): Promise<VoidCorruptionResult> {
  const patch = { voidCorruption: step };
  const rows = await tx
    .update(characters)
    .set({ data: sql`${dataOrEmpty()} || ${JSON.stringify(patch)}::jsonb`, updatedAt: new Date() })
    .where(eq(characters.id, characterId))
    .returning();
  return rows[0] ? { ok: true, character: rows[0] } : { ok: false, reason: "not_found" };
}

/**
 * The DM sets or moves the character's Void corruption step. Like HP: under a
 * row lock, on the stored value, so two quick clicks count twice. The step
 * stays between 0 and the number of `stages` in the live game data (the route
 * refuses a level above it; a delta stops at the ends). From the stage where
 * the DM takes over there is no way back by steps: a lower step is refused,
 * and only releasing the corruption (dmReleaseVoidCorruption) clears it.
 */
export async function dmSetVoidCorruption(
  characterId: number,
  dmUserId: string,
  campaignId: number,
  change: { level: number } | { delta: number },
  stages: readonly VoidStageData[],
): Promise<VoidCorruptionResult> {
  return db.transaction(async (tx): Promise<VoidCorruptionResult> => {
    const row = await lockDmCharacterData(tx, characterId, dmUserId, campaignId);
    if (!row) return { ok: false, reason: "not_found" };
    const current = clampVoidCorruption(CharacterDataSchema.shape.voidCorruption.parse(dataOf(row.data).voidCorruption), stages);
    const wanted = clampVoidCorruption("delta" in change ? current + change.delta : change.level, stages);
    if (wanted < current && gmTakesOverAt(current, stages)) return { ok: false, reason: "final_stage" };
    return writeVoidCorruption(tx, characterId, wanted);
  });
}

/**
 * The DM releases the character from the Void: the step goes to 0 from any
 * stage, also from the one where the DM takes over, which lowering by steps
 * refuses. An explicit action of its own (the sheet asks the DM to confirm
 * it), with the same DM check and row lock as dmSetVoidCorruption.
 */
export async function dmReleaseVoidCorruption(characterId: number, dmUserId: string, campaignId: number): Promise<VoidCorruptionResult> {
  return db.transaction(async (tx): Promise<VoidCorruptionResult> => {
    const row = await lockDmCharacterData(tx, characterId, dmUserId, campaignId);
    if (!row) return { ok: false, reason: "not_found" };
    return writeVoidCorruption(tx, characterId, 0);
  });
}

/** The DM gives a character back its try at stealing, as a long rest does. */
export async function dmResetSteal(characterId: number, dmUserId: string, campaignId: number): Promise<typeof characters.$inferSelect | null> {
  return db.transaction(async (tx) => {
    const row = await lockDmCharacterData(tx, characterId, dmUserId, campaignId);
    if (!row) return null;
    const rows = await tx
      .update(characters)
      .set({ data: sql`${dataOrEmpty()} || ${JSON.stringify({ stealing: null })}::jsonb`, updatedAt: new Date() })
      .where(eq(characters.id, characterId))
      .returning();
    return rows[0] ?? null;
  });
}

/**
 * The DM releases the long rest: every live character of the campaign
 * may take one long rest there, which uses it up. Locks in the order of LOCK
 * ORDER (character-actions.ts): the campaign FOR SHARE, then its characters
 * in id order in one statement. Returns how many characters got it, or null
 * when the user is not the campaign's DM.
 */
export async function dmReleaseLongRest(dmUserId: string, campaignId: number): Promise<number | null> {
  return db.transaction(async (tx) => {
    const [campaign] = await tx
      .select({ id: campaigns.id })
      .from(campaigns)
      .where(and(eq(campaigns.id, campaignId), eq(campaigns.userId, dmUserId), isNull(campaigns.deletedAt)))
      .for("share");
    if (!campaign) return null;
    const locked = await tx
      .select({ id: characters.id })
      .from(characters)
      .where(and(eq(characters.campaignId, campaignId), isNull(characters.deletedAt)))
      .orderBy(characters.id)
      .for("update");
    if (locked.length === 0) return 0;
    const rows = await tx
      .update(characters)
      .set({ data: sql`${dataOrEmpty()} || ${JSON.stringify({ longRestReleasedIn: campaignId })}::jsonb`, updatedAt: new Date() })
      .where(inArray(characters.id, locked.map((r) => r.id)))
      .returning({ id: characters.id });
    return rows.length;
  });
}

/**
 * The DM raises or lowers a character's attributes and skills. Changes are
 * deltas applied in SQL against the stored values, key by key: only the stats
 * the DM changed are touched, and an XP purchase made meanwhile is kept.
 * No cap: the creation cap (maxPointsPerField) is for building a character, and
 * values bought with XP go past it. Never below 0.
 */
export async function dmAdjustStats(
  characterId: number,
  dmUserId: string,
  campaignId: number,
  deltas: { attributes?: Record<string, number>; skills?: Record<string, number> },
): Promise<CharacterRow | null> {
  const changed = (m?: Record<string, number>): Record<string, number> | undefined =>
    m ? Object.fromEntries(Object.entries(m).filter(([, d]) => d !== 0)) : undefined;

  return withDmCharacter(characterId, dmUserId, campaignId, async (tx) => {
    const rows = await tx
      .update(characters)
      .set({
        data: incrementStatMaps(dataOrEmpty(), { attributes: changed(deltas.attributes), skills: changed(deltas.skills) }),
        updatedAt: new Date(),
      })
      .where(eq(characters.id, characterId))
      .returning();
    return rows[0] ?? null;
  });
}

export async function dmUpdateEquipmentHp(
  characterId: number,
  dmUserId: string,
  campaignId: number,
  piece: { index: number; stashId?: number; name?: string },
  hp: number,
): Promise<CharacterRow | null> {
  // Read and write under a row lock, find the piece by its
  // stash id or name (the index came from the sheet's tolerant list, which can
  // skip broken rows, so it could point at another piece), and give the
  // equipped copy the same HP, which never reached it before.
  return withDmCharacter(characterId, dmUserId, campaignId, async (tx, data) => {
    const charData = dataOf(data);
    const dmEquipment = Array.isArray(charData.dmEquipment) ? [...(charData.dmEquipment as Record<string, unknown>[])] : [];
    const at = piece.stashId !== undefined
      ? dmEquipment.findIndex((x) => x?.stashId === piece.stashId)
      : piece.name !== undefined
        ? dmEquipment.findIndex((x) => x?.name === piece.name)
        : piece.index;
    if (at < 0 || at >= dmEquipment.length) return null;

    const item = dmEquipment[at];
    // The max is the stash entry's, as the sheet and a repair have it: the
    // copy the row kept when the piece was given goes stale when the DM edits
    // the entry (heldDmEquipment). The row's own only without such an entry.
    const parsed = DmEquipmentSchema.safeParse(item);
    const stashId = parsed.success ? parsed.data.stashId : undefined;
    const shown = parsed.success ? heldDmEquipment(parsed.data, await getStashEntries(campaignId, stashId ? [stashId] : [], tx)) : item;
    const maxHp = Number(shown.maxHp ?? shown.hp ?? 0) || 0;
    const newHp = Math.max(0, Math.min(hp, maxHp));
    dmEquipment[at] = { ...item, hp: newHp };

    const patch: Record<string, unknown> = { dmEquipment };
    const copyName = typeof item.name === "string" ? `${item.name}${DM_COPY_SUFFIX}` : null;
    if (copyName) {
      const armor = Array.isArray(charData.equippedArmor) ? (charData.equippedArmor as Record<string, unknown>[]) : [];
      // By stash id first: a copy's stored name can be the stash's new one.
      const isCopy = (c: { name?: unknown; stashId?: unknown } | null | undefined) =>
        !!c && ((item.stashId != null && c.stashId === item.stashId) || c.name === copyName);
      if (armor.some(isCopy)) {
        patch.equippedArmor = armor.map((a) => (isCopy(a) ? { ...a, hp: newHp } : a));
      }
      const shield = charData.equippedShield as Record<string, unknown> | null | undefined;
      if (isCopy(shield)) patch.equippedShield = { ...shield, hp: newHp };
    }

    const rows = await tx
      .update(characters)
      .set({ data: sql`${characters.data} || ${JSON.stringify(patch)}::jsonb`, updatedAt: new Date() })
      .where(eq(characters.id, characterId))
      .returning();
    return rows[0] ?? null;
  });
}
