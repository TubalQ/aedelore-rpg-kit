import { db } from "@/lib/db/client";
import { CodedHttpError } from "@/lib/api/http-error";
import { lockStashEntryForGive } from "@/lib/db/queries/stash";
import { findOwnCharacter, lockCharacters, mergeCharacterData, requireInCampaign, requireLockedOwn } from "@/lib/db/queries/character-actions";
import { planPlayerGive } from "@/lib/character/player-give";
import { startingGearLocked } from "@/lib/character/starting-gear";
import { heldStashId } from "@/lib/stash/holdings";
import type { PlayerGive } from "@/lib/schemas/character";

// A player gives something from their character to another character in the
// same campaign. The planning is lib/character/player-give.ts; this is
// the transaction. The locks follow LOCK ORDER (character-actions.ts): the
// stash entry first, then the campaign, then both characters in id order in
// one statement. A player's sheet save cannot do this: it never writes
// dmEquipment and keeps only quest items the character already holds.

/**
 * Moves the item from the caller's character `giverId` to `give.toCharacterId`.
 * Throws CodedHttpError: 404 notFound when the giver is not the caller's live
 * character, 409 giveNotInCampaign when it is in no live campaign, 400
 * giveTargetInvalid when the recipient is not another live character of that
 * campaign, 404 itemNotHeld when the giver does not hold the item (or not that
 * many), 409 giveStartingGearOpen when it is starting gear and the giver's
 * race and class step is open, 409 giveFreePick when it is a free pick, 413
 * accountOverBudget when the recipient grew past its owner's budget. Nothing
 * is written unless both patches are.
 */
export async function playerGiveItem(giverId: number, userId: string, give: PlayerGive): Promise<void> {
  await db.transaction(async (tx) => {
    const own = requireInCampaign(await findOwnCharacter(tx, giverId, userId), "giveNotInCampaign");
    if (give.toCharacterId === giverId) throw new CodedHttpError(400, "giveTargetInvalid");

    const stashId = heldStashId(own.data, give.item);
    if (stashId !== undefined && give.item.kind !== "inventory") {
      // Held, an entry cannot be deleted (deleteStashEntry); the share lock
      // keeps it so until the move has committed.
      if (!(await lockStashEntryForGive(tx, own.campaignId, give.item.kind, stashId))) throw new CodedHttpError(404, "itemNotHeld");
    }

    // A recipient of another campaign is neither locked nor read.
    const locked = await lockCharacters(tx, [giverId, give.toCharacterId], own.campaignId);
    const from = await requireLockedOwn(tx, locked, giverId, userId, "giveNotInCampaign");
    const to = locked.get(give.toCharacterId);
    if (!to) throw new CodedHttpError(400, "giveTargetInvalid");

    const plan = planPlayerGive(from.data, to.data, give.item);
    // A row that moved under another stash entry than the one locked: the
    // sheet changed between the read and the lock.
    if (!plan || (plan.stashId !== undefined && plan.stashId !== stashId)) throw new CodedHttpError(404, "itemNotHeld");
    // Starting gear stays while the race and class step is open: a
    // new race or class would put on a new set, and the given one would be
    // a set handed out for free.
    if (plan.startingGear && startingGearLocked(from)) throw new CodedHttpError(409, "giveStartingGearOpen");
    // A free pick stays with the character that picked it: the recipient
    // may not pick freely (a locked step), and the giver could pick more.
    if (plan.freePick) throw new CodedHttpError(409, "giveFreePick");

    // The giver's row only shrinks; the recipient's growth counts against its owner.
    await mergeCharacterData(tx, from.id, plan.from);
    await mergeCharacterData(tx, to.id, plan.to);
  });
}
