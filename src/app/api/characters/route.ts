import { NextRequest, NextResponse } from "next/server";
import { assertFieldSizes, assertUnderCount } from "@/lib/api/limits";
import { apiAuth as auth } from "@/lib/auth/api-auth";
import { CharacterDataSchema, CreateCharacterSchema } from "@/lib/schemas/character";
import { validDataPatch } from "@/lib/api/data-patch";
import { assertNoRetiredChoice, raceClassData } from "@/lib/api/race-class";
import { assertPotionsWithin, assertWithinMax, assertWithinRules } from "@/lib/api/rules-check";
import { loadPotions, loadRules } from "@/systems/load";
import { getCharactersByUser, createCharacter } from "@/lib/db/queries/characters";
import { withApi, readJson, codedError, validationError } from "@/lib/api/route-helpers";
import { ownedGearGrowth, ownedGearOf } from "@/lib/character/owned-gear";

export const GET = withApi(async (): Promise<NextResponse> => {
  const session = await auth();
  if (!session?.user?.id) {
    return codedError(401, "unauthorized");
  }

  const chars = await getCharactersByUser(session.user.id);
  return NextResponse.json(chars);
});

export const POST = withApi(async (req: NextRequest): Promise<NextResponse> => {
  const session = await auth();
  if (!session?.user?.id) {
    return codedError(401, "unauthorized");
  }

  const body = await readJson(req);
  const parsed = CreateCharacterSchema.safeParse(body);
  if (!parsed.success) {
    throw validationError(parsed.error);
  }

  // The wizard's choices go into the one insert: a failure leaves
  // nothing behind, and a retry cannot make a second character.
  const fromRaceClass = parsed.data.raceClass ? await raceClassData(parsed.data.raceClass) : {};
  let fromWizard: Record<string, unknown> = {};
  if (parsed.data.data) {
    fromWizard = validDataPatch(CharacterDataSchema, parsed.data.data, "character");
    await assertFieldSizes(fromWizard);
  }
  // A new character starts with the rules block's willpower; the
  // wizard's data is held to the same bounds as a save.
  const rules = await loadRules();
  const initial = { willpower: rules.willpower.start, ...fromRaceClass, ...fromWizard };
  // A retired class or religion is kept by the characters that have
  // it, never taken up by a new one: through raceClass or through data. The
  // raceClass choice is checked on its own too, so data that overrides its
  // class or religion cannot keep the starting set a retired one gave.
  assertNoRetiredChoice(fromRaceClass);
  assertNoRetiredChoice(initial);
  assertWithinRules(initial, rules);
  assertPotionsWithin(initial, await loadPotions());
  assertWithinMax(initial);
  // The owned gear a new sheet starts with is the starting set the server
  // builds (raceClass); the wizard's data makes none (ownedGearGrowth).
  const grown = ownedGearGrowth(ownedGearOf(fromRaceClass), ownedGearOf(initial));
  if (grown) return codedError(400, "ownedGearChanged", { field: grown.field, name: grown.name });
  await assertUnderCount("characters", session.user.id);
  const char = await createCharacter(
    session.user.id,
    parsed.data.name,
    parsed.data.campaignId,
    initial,
  );
  if (!char) {
    return codedError(403, "notCampaignMember");
  }
  if (char === "one_per_campaign") {
    return codedError(409, "onePerCampaign");
  }
  if (char === "name_taken") {
    return codedError(409, "nameTaken", { name: parsed.data.name.trim() });
  }
  return NextResponse.json(char, { status: 201 });
});
