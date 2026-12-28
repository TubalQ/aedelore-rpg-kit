import { NextRequest, NextResponse } from "next/server";
import { assertFieldSizes } from "@/lib/api/limits";
import { validDataPatch } from "@/lib/api/data-patch";
import { CharacterDataSchema, UpdateCharacterSchema } from "@/lib/schemas/character";
import {
  getCharacterForViewer,
  updateCharacter,
  softDeleteCharacter,
} from "@/lib/db/queries/characters";
import { CodedHttpError, parseBody, parseId, requireApiUser, withApi } from "@/lib/api/route-helpers";
import { loadPotions, loadRules } from "@/systems/load";
import { aboveMaxError, assertWithinRules, potionError } from "@/lib/api/rules-check";
import { retiredChoiceError } from "@/lib/api/race-class";

type Params = { params: Promise<{ id: string }> };

export const GET = withApi(async (_req: NextRequest, { params }: Params): Promise<NextResponse> => {
  const user = await requireApiUser();
  const id = parseId((await params).id);
  const char = await getCharacterForViewer(id, user.id);
  if (!char) throw new CodedHttpError(404, "notFound");
  return NextResponse.json(char);
});

export const PUT = withApi(async (req: NextRequest, { params }: Params): Promise<NextResponse> => {
  const user = await requireApiUser();
  const id = parseId((await params).id);
  const { data, base, tried, ...rest } = await parseBody(req, UpdateCharacterSchema);

  // The strict form of the schema every read uses: unknown keys and values
  // the read would turn into defaults are refused, and what passes is stored
  // in the shape a later read returns.
  let dataPatch: Record<string, unknown> | undefined;
  const rules = data ? await loadRules() : undefined;
  if (data && rules) {
    dataPatch = validDataPatch(CharacterDataSchema, data, "character");
    // The bounds of the rules block (willpower, bleed, food, ...), for the
    // owner and the DM alike; the field is named, so autosave drops only it.
    // A number merged with a change made meanwhile is held to them too
    // (updateCharacter).
    assertWithinRules(dataPatch, rules);
    await assertFieldSizes(dataPatch);
  }

  // The potions' caps and classes, and HP and arcana against their max, are
  // checked against the stored values after the merge (updateCharacter).
  const potions = dataPatch && "potions" in dataPatch ? await loadPotions() : undefined;
  const result = await updateCharacter(id, user.id, { ...rest, data: dataPatch, base, tried, potions, rules });
  if (!result.ok) {
    if (result.reason === "campaign_change") throw new CodedHttpError(409, "leaveCampaignFirst");
    if (result.reason === "name_taken") throw new CodedHttpError(409, "nameTaken", { name: result.name.trim() });
    if (result.reason === "rename_dm_only") throw new CodedHttpError(403, "renameDmOnly");
    if (result.reason === "one_per_campaign") throw new CodedHttpError(409, "onePerCampaign");
    // 400: the same list is refused however often it is sent, so the sheet's
    // autosave stops retrying and shows why (isFinalRejection).
    if (result.reason === "wear_slot_full") {
      // The sort's label in both languages: the page picks the player's (rule 4).
      throw new CodedHttpError(400, "wearSlotFull", { slot: result.labelEn, slotSv: result.labelSv, limit: result.limit });
    }
    if (result.reason === "not_wearable") throw new CodedHttpError(400, "notWearable", { name: result.name });
    // 400 for the same reason, with the field: autosave drops only that field.
    if (result.reason === "potion_over_max" || result.reason === "potion_not_for_class") throw potionError(result);
    if (result.reason === "value_above_max") throw aboveMaxError(result);
    // A change into a retired class or religion: the whole save is
    // refused, with no field, so autosave never retries it without the choice.
    if (result.reason === "retired_choice") throw retiredChoiceError(result.refused);
    // Owned gear the save would make (ownedGearGrowth), or free picks where
    // the sheet does not pick freely (freeGearGrowth): the field names the
    // list it grew in, and the sheet drops the gear keys together.
    if (result.reason === "owned_gear_changed" || result.reason === "free_gear_changed") {
      const code = result.reason === "owned_gear_changed" ? "ownedGearChanged" : "freeGearChanged";
      throw new CodedHttpError(400, code, { field: result.field, name: result.name }, { field: result.field, name: result.name });
    }
    // Worthiness keeps its own code, which the sheet and the MCP know; the
    // other keys only the DM writes in a campaign (the potion counts) share one.
    if (result.reason === "dm_in_campaign") {
      if (result.field === "worthiness") throw new CodedHttpError(400, "worthinessDmOnly", { field: "worthiness" }, { field: "worthiness" });
      throw new CodedHttpError(400, "dmOnlyInCampaign", { field: result.field }, { field: result.field });
    }
    throw new CodedHttpError(404, "notFound");
  }
  // Keys not written because they changed meanwhile: only when there are any.
  return NextResponse.json(result.conflicts.length > 0 ? { ...result.character, conflicts: result.conflicts } : result.character);
});

export const DELETE = withApi(async (_req: NextRequest, { params }: Params): Promise<NextResponse> => {
  const user = await requireApiUser();
  const id = parseId((await params).id);
  const deleted = await softDeleteCharacter(id, user.id);
  if (!deleted) throw new CodedHttpError(404, "notFound");
  return NextResponse.json({ success: true });
});
