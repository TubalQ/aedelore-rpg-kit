import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { apiAuth as auth } from "@/lib/auth/api-auth";
import {
  DmGiveXpSchema,
  DmResetXpSchema,
  DmGiveItemSchema,
  DmRemoveItemSchema,
  DmGiveEquipmentSchema,
  DmRemoveEquipmentSchema,
  DmSetLocksSchema,
  DmUpdateHpSchema,
  DmSetVoidCorruptionSchema,
  DmReleaseVoidCorruptionSchema,
  DmAdjustStatsSchema,
  DmUpdateEquipmentHpSchema,
} from "@/lib/schemas/character";
import {
  dmGiveXp,
  dmResetXp,
  dmGiveItem,
  dmRemoveItem,
  dmGiveEquipment,
  dmRemoveEquipment,
  dmSetLocks,
  dmUpdateHp,
  dmSetVoidCorruption,
  dmReleaseVoidCorruption,
  dmAdjustStats,
  dmUpdateEquipmentHp,
  dmResetSteal,
  dmReleaseLongRest,
} from "@/lib/db/queries/characters";
import { detachOwnCharacter } from "@/lib/db/queries/campaigns";
import { withApi, parseId, readJson, HttpError, CodedHttpError, codedError, validationError } from "@/lib/api/route-helpers";
import type { TakeBackResult } from "@/lib/db/queries/characters";
import { getVoidStages } from "@/lib/domain/void-corruption";

const ActionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("giveXp"), ...DmGiveXpSchema.shape }),
  z.object({ action: z.literal("resetXp"), ...DmResetXpSchema.shape }),
  z.object({ action: z.literal("giveItem"), ...DmGiveItemSchema.shape }),
  z.object({ action: z.literal("removeItem"), ...DmRemoveItemSchema.shape }),
  z.object({ action: z.literal("giveEquipment"), ...DmGiveEquipmentSchema.shape }),
  z.object({ action: z.literal("removeEquipment"), ...DmRemoveEquipmentSchema.shape }),
  z.object({ action: z.literal("setLocks"), ...DmSetLocksSchema.shape }),
  z.object({ action: z.literal("updateHp"), ...DmUpdateHpSchema.shape }),
  z.object({ action: z.literal("setVoidCorruption"), ...DmSetVoidCorruptionSchema.shape }),
  // Back to 0 from any stage, also where lowering by steps is refused.
  z.object({ action: z.literal("releaseVoidCorruption"), ...DmReleaseVoidCorruptionSchema.shape }),
  z.object({ action: z.literal("adjustStats"), ...DmAdjustStatsSchema.shape }),
  z.object({ action: z.literal("updateEquipmentHp"), ...DmUpdateEquipmentHpSchema.shape }),
  // The character gets its try at stealing back, as on a long rest.
  z.object({ action: z.literal("resetSteal"), characterId: z.number().int().positive() }),
  // Every character of the campaign may take one long rest.
  z.object({ action: z.literal("releaseLongRest") }),
  // The DM's own character leaves the DM's own campaign.
  z.object({ action: z.literal("detachOwn"), characterId: z.number().int().positive() }),
]);

type Params = { params: Promise<{ id: string }> };

// Taking back something the character does not have is an error the DM
// should see (a rename, or someone already took it), never a silent success.
function takenBack(result: TakeBackResult): { success: true } | null {
  if (result.taken) return { success: true };
  if (result.reason === "notHeld") throw new CodedHttpError(404, "itemNotHeld");
  return null;
}

export const POST = withApi(async (req: NextRequest, { params }: Params): Promise<NextResponse> => {
  const session = await auth();
  if (!session?.user?.id) {
    return codedError(401, "unauthorized");
  }

  const { id } = await params;
  const campaignId = parseId(id);

  const body = await readJson(req);
  const parsed = ActionSchema.safeParse(body);
  if (!parsed.success) {
    throw validationError(parsed.error);
  }

  const dmUserId = session.user.id;
  const data = parsed.data;
  let result: unknown = null;

  switch (data.action) {
    case "giveXp":
      result = await dmGiveXp(data.characterId, dmUserId, campaignId, data.amount);
      break;
    case "resetXp":
      result = await dmResetXp(data.characterId, dmUserId, campaignId);
      break;
    case "giveItem":
      result = await dmGiveItem(data.characterId, dmUserId, campaignId, data.item, { move: data.move });
      break;
    case "removeItem":
      result = takenBack(await dmRemoveItem(data.characterId, dmUserId, campaignId, { name: data.itemName, stashId: data.stashId }));
      break;
    case "giveEquipment":
      result = await dmGiveEquipment(data.characterId, dmUserId, campaignId, data.equipment, { move: data.move });
      break;
    case "removeEquipment":
      result = takenBack(await dmRemoveEquipment(data.characterId, dmUserId, campaignId, { name: data.equipmentName, stashId: data.stashId }));
      break;
    case "setLocks":
      result = await dmSetLocks(data.characterId, dmUserId, campaignId, {
        raceClassLocked: data.raceClassLocked,
        attributesLocked: data.attributesLocked,
        abilitiesLocked: data.abilitiesLocked,
      });
      break;
    case "updateHp":
      if ((data.hp === undefined) === (data.delta === undefined)) throw new HttpError(400, "Send hp or delta");
      result = await dmUpdateHp(data.characterId, dmUserId, campaignId, data.delta !== undefined ? { delta: data.delta } : { hp: data.hp ?? 0 });
      break;
    case "setVoidCorruption": {
      if ((data.level === undefined) === (data.delta === undefined)) throw new HttpError(400, "Send level or delta");
      // The meter is as long as the live game data's list of stages.
      const stages = getVoidStages();
      const max = stages.length;
      if (data.level !== undefined && data.level > max) throw new CodedHttpError(400, "voidCorruptionRange", { max });
      const set = await dmSetVoidCorruption(data.characterId, dmUserId, campaignId, data.delta !== undefined ? { delta: data.delta } : { level: data.level ?? 0 }, stages);
      if (!set.ok && set.reason === "final_stage") throw new CodedHttpError(409, "voidCorruptionFinal");
      result = set.ok ? set.character : null;
      break;
    }
    case "resetSteal":
      result = await dmResetSteal(data.characterId, dmUserId, campaignId);
      break;
    case "releaseLongRest": {
      const released = await dmReleaseLongRest(dmUserId, campaignId);
      result = released === null ? null : { released };
      break;
    }
    case "releaseVoidCorruption": {
      const released = await dmReleaseVoidCorruption(data.characterId, dmUserId, campaignId);
      result = released.ok ? released.character : null;
      break;
    }
    case "adjustStats":
      result = await dmAdjustStats(data.characterId, dmUserId, campaignId, {
        attributes: data.attributes,
        skills: data.skills,
      });
      break;
    case "updateEquipmentHp":
      result = await dmUpdateEquipmentHp(data.characterId, dmUserId, campaignId, { index: data.equipmentIndex, stashId: data.stashId, name: data.name }, data.hp);
      break;
    case "detachOwn":
      result = (await detachOwnCharacter(campaignId, data.characterId, dmUserId)) ? { success: true } : null;
      break;
  }

  if (!result) {
    return codedError(404, "notDmOrNotFound");
  }

  return NextResponse.json(result);
});
