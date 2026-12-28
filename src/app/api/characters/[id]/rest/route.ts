import { randomInt } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { RestSchema } from "@/lib/schemas/character";
import { restCharacter } from "@/lib/db/queries/characters";
import { CodedHttpError, parseBody, parseId, requireApiUser, withApi } from "@/lib/api/route-helpers";
import { loadActiveSystem } from "@/systems/load";

type Params = { params: Promise<{ id: string }> };

const REFUSAL_CODES = { bleeding: "restBleeding", transformed: "restTransformed", down: "restDown" } as const;

// A short or a long rest, by the character's owner or its campaign's
// DM: what it gives back is the rules kind's `rest` block, worked out and
// saved on the stored row, with the HP dice rolled here. Returns the
// character, what changed (with the roll) and whether a spent try at
// stealing came back.
export const POST = withApi(async (req: NextRequest, { params }: Params): Promise<NextResponse> => {
  const user = await requireApiUser();
  const id = parseId((await params).id);
  const { kind } = await parseBody(req, RestSchema);
  const system = await loadActiveSystem();
  // A class's transforms, as getTransformsForClass reads them on the sheet.
  const transformsFor = (cls: string | null) => (cls && Object.hasOwn(system.classes.data, cls) ? system.transforms[cls] : undefined);
  const result = await restCharacter(id, user.id, kind, { rules: system.rules, transformsFor }, (sides) => randomInt(1, sides + 1));
  if (!result.ok) {
    if (result.reason === "refused") throw new CodedHttpError(409, REFUSAL_CODES[result.refusal]);
    if (result.reason === "no_rest") throw new CodedHttpError(409, "restNotInGame");
    if (result.reason === "waiting") throw new CodedHttpError(409, "restWaitsForDm");
    throw new CodedHttpError(404, "notFound");
  }
  return NextResponse.json({ character: result.character, kind, changes: result.changes, stealReset: result.stealReset });
});
