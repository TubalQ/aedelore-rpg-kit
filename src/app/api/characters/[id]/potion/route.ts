import { randomInt } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { UsePotionSchema } from "@/lib/schemas/character";
import { usePotion } from "@/lib/db/queries/characters";
import { potionLabel, type PotionUseRefusal } from "@/lib/domain/potions";
import { CodedHttpError, parseBody, parseId, requireApiUser, withApi } from "@/lib/api/route-helpers";
import type { ApiErrorCode } from "@/lib/api/error-codes";
import { loadActiveSystem } from "@/systems/load";

type Params = { params: Promise<{ id: string }> };

const REFUSAL_CODES = { noneLeft: "potionNoneLeft", down: "potionDown", transformed: "potionTransformed" } as const satisfies Record<PotionUseRefusal, ApiErrorCode>;

// Drinking one potion from the sheet, by the character's owner or its
// campaign's DM: one is taken from the count, and what the potion's `use`
// gives (an HP roll, Arcana) is worked out and saved on the stored row, with
// the dice rolled here. Returns the character, the potion and what changed
// (with the roll).
export const POST = withApi(async (req: NextRequest, { params }: Params): Promise<NextResponse> => {
  const user = await requireApiUser();
  const id = parseId((await params).id);
  const { potionId } = await parseBody(req, UsePotionSchema);
  const system = await loadActiveSystem();
  // A class's transforms, as getTransformsForClass reads them on the sheet.
  const transformsFor = (cls: string | null) => (cls && Object.hasOwn(system.classes.data, cls) ? system.transforms[cls] : undefined);
  const result = await usePotion(id, user.id, potionId, { potions: system.potions.potions, transformsFor }, (sides) => randomInt(1, sides + 1));
  if (!result.ok) {
    if (result.reason === "unknown_potion") throw new CodedHttpError(409, "potionUnknown", { potion: potionId });
    if (result.reason === "refused") {
      const names = { potion: potionLabel(result.potion, "en"), potionSv: potionLabel(result.potion, "sv") };
      throw new CodedHttpError(409, REFUSAL_CODES[result.refusal], names);
    }
    throw new CodedHttpError(404, "notFound");
  }
  return NextResponse.json({ character: result.character, potion: result.potion.id, changes: result.changes });
});
