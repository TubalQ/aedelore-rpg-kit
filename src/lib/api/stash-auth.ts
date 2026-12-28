import { parseId, requireApiUser } from "@/lib/api/route-helpers";
import { CodedHttpError } from "@/lib/api/http-error";
import { getStashEntry, verifyDmOwnsCampaign } from "@/lib/db/queries/stash";
import { dmGiveEquipment, dmGiveItem } from "@/lib/db/queries/characters";
import { STASH_KIND_TABLE, StashQuestSchema, isPlaceableKind, type StashKind } from "@/lib/schemas/stash";

/** The campaign id from the route, when the caller is its DM (else 404). */
export async function requireStashDm(rawCampaignId: string): Promise<{ campaignId: number; userId: string }> {
  const user = await requireApiUser();
  const campaignId = parseId(rawCampaignId);
  if (!(await verifyDmOwnsCampaign(campaignId, user.id))) throw new CodedHttpError(404, "notFoundOrNotDm");
  return { campaignId, userId: user.id };
}

/** The stash entry from the route, in a campaign the caller is DM of (else 404). */
export async function requireStashEntry(rawCampaignId: string, rawStashId: string) {
  const { campaignId, userId } = await requireStashDm(rawCampaignId);
  const stashId = parseId(rawStashId, "stash id");
  const entry = await getStashEntry(campaignId, stashId);
  if (!entry) throw new CodedHttpError(404, "stashEntryNotFound");
  return { campaignId, userId, stashId, entry };
}

/**
 * Hands a stash entry to a character in the campaign; the entry stays in the
 * stash and the character gets a linked copy. A kind that cannot be handed
 * out (STASH_KIND_TABLE) is refused with a code. Null: no such character in
 * the campaign.
 */
export async function giveStashEntry(
  entry: { id: number; kind: StashKind; data: Record<string, unknown> },
  characterId: number,
  userId: string,
  campaignId: number,
): Promise<unknown> {
  // A kind that is never placed is not handed out either, and the error says where it goes instead.
  if (!isPlaceableKind(entry.kind)) throw new CodedHttpError(400, "stashNotPlaceable");
  if (!STASH_KIND_TABLE[entry.kind].giveable) throw new CodedHttpError(400, "stashNotGiveable");
  switch (entry.kind) {
    case "quest":
      return dmGiveItem(characterId, userId, campaignId, { ...StashQuestSchema.parse(entry.data), stashId: entry.id });
    case "equipment":
      return dmGiveEquipment(characterId, userId, campaignId, { ...entry.data, stashId: entry.id });
    default:
      throw new CodedHttpError(400, "stashNotGiveable");
  }
}
