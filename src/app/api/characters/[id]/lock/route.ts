import { NextRequest, NextResponse } from "next/server";
import { apiAuth as auth } from "@/lib/auth/api-auth";
import { LockStepSchema } from "@/lib/schemas/character";
import { lockCharacterStep, getCharacterById } from "@/lib/db/queries/characters";
import { withApi, parseId, readJson, codedError, validationError } from "@/lib/api/route-helpers";
import { creationLockGuard } from "@/lib/api/creation-lock";

type Params = { params: Promise<{ id: string }> };

export const POST = withApi(async (req: NextRequest, { params }: Params): Promise<NextResponse> => {
  const session = await auth();
  if (!session?.user?.id) {
    return codedError(401, "unauthorized");
  }

  const { id } = await params;
  const charId = parseId(id);

  const body = await readJson(req);
  const parsed = LockStepSchema.safeParse(body);
  if (!parsed.success) {
    throw validationError(parsed.error);
  }

  // Lås är en kampanjfunktion: utanför kampanj får spelaren låsa/låsa upp
  // fritt, men i en kampanj är upplåsning DM:ns beslut (via control-endpointen).
  if (parsed.data.locked === false) {
    const character = await getCharacterById(charId, session.user.id);
    if (!character) {
      return codedError(404, "notFound");
    }
    // Locks set in a campaign stay the DM's after the character leaves.
    if (character.campaignId != null || character.locksDmHeld) return codedError(403, "unlockDmOnly");
  }

  // The owner's lock closes a creation step: the server checks the budget,
  // the per-field cap and the slots (creation-lock.ts). The DM locks through
  // the control endpoint, unchecked.
  const updated = await lockCharacterStep(
    charId,
    session.user.id,
    parsed.data.step,
    parsed.data.locked,
    parsed.data.locked ? await creationLockGuard(parsed.data.step) : undefined,
  );
  if (!updated) {
    return codedError(404, "notFound");
  }

  return NextResponse.json(updated);
});
