import { NextRequest, NextResponse } from "next/server";
import { ApplyRaceClassSchema, PotionCountsSchema } from "@/lib/schemas/character";
import { DM_IN_CAMPAIGN_KEYS } from "@/lib/schemas/character-policy";
import { getCharacterForViewer, updateCharacter } from "@/lib/db/queries/characters";
import { raceClassChoice, retiredChoiceError } from "@/lib/api/race-class";
import { aboveMaxError, potionError } from "@/lib/api/rules-check";
import { resetPotions } from "@/lib/domain/potions";
import { CodedHttpError, parseBody, parseId, requireApiUser, withApi } from "@/lib/api/route-helpers";

type Params = { params: Promise<{ id: string }> };

// Sets race/class/religion and applies the starting stats and equipment with
// the same domain functions the character wizard uses, so every client (web,
// MCP) gets identical results from one implementation (lib/api/race-class.ts).
// The new starting gear is put on in place of the old choice's, against the
// row under its lock (updateCharacter's newChoiceGear): the starting gear held
// (marked `starting`, worn or in the pack) is taken back and bought gear that
// was worn goes to the pack. The purse is not written: updateCharacter
// changes the gold by the difference in starting gold (goldForNewChoice) and
// silver and copper stay.
export const POST = withApi(async (req: NextRequest, { params }: Params): Promise<NextResponse> => {
  const user = await requireApiUser();
  const id = parseId((await params).id);
  const input = await parseBody(req, ApplyRaceClassSchema);
  const { data, gear } = await raceClassChoice(input);
  const char = await getCharacterForViewer(id, user.id);
  if (!char) throw new CodedHttpError(404, "notFound");
  if (char.raceClassLocked && !char.viewerIsDm) {
    throw new CodedHttpError(409, "raceClassLocked");
  }
  // In a campaign only the DM changes Worthiness: for anyone else the
  // character keeps the value it has, and the rest of the choice applies.
  // The potions are the exception: a new choice resets them to its starting
  // counts, which updateCharacter lets the owner write while the step is open.
  if (char.campaignId != null && !char.viewerRunsCampaign) for (const key of DM_IN_CAMPAIGN_KEYS) if (key !== "potions") delete data[key];
  // The potions merge per potion: the ones the new class does not have are
  // written as 0, so the old class's own potion is reset as before.
  data.potions = resetPotions(char.data.potions, PotionCountsSchema.parse(data.potions));
  const result = await updateCharacter(id, user.id, { data, newChoiceGear: gear });
  if (!result.ok) {
    if (result.reason === "potion_over_max" || result.reason === "potion_not_for_class") throw potionError(result);
    if (result.reason === "value_above_max") throw aboveMaxError(result);
    if (result.reason === "retired_choice") throw retiredChoiceError(result.refused);
    if (result.reason === "dm_in_campaign") throw new CodedHttpError(400, "dmOnlyInCampaign", { field: result.field }, { field: result.field });
    throw new CodedHttpError(404, "notFound");
  }
  return NextResponse.json(result.character);
});
