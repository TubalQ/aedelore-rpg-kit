import { NextRequest, NextResponse } from "next/server";
import { apiAuth as auth } from "@/lib/auth/api-auth";
import { CharacterDataSchema, SpendXpSchema } from "@/lib/schemas/character";
import { overXpCap } from "@/lib/domain/rules";
import { loadRules } from "@/systems/load";
import { getCharacterById, spendXp } from "@/lib/db/queries/characters";
import { withApi, parseId, readJson, codedError, validationError } from "@/lib/api/route-helpers";

type Params = { params: Promise<{ id: string }> };

export const POST = withApi(async (req: NextRequest, { params }: Params): Promise<NextResponse> => {
  const session = await auth();
  if (!session?.user?.id) {
    return codedError(401, "unauthorized");
  }

  const { id } = await params;
  const charId = parseId(id);

  const body = await readJson(req);
  const parsed = SpendXpSchema.safeParse(body);
  if (!parsed.success) {
    throw validationError(parsed.error);
  }

  const updated = await spendXp(charId, session.user.id, parsed.data);
  if (!updated) {
    // Someone else's character, or none, is a 404 like on the other character
    // routes: "not enough XP" answered about characters of other groups too.
    const char = await getCharacterById(charId, session.user.id);
    if (!char) {
      return codedError(404, "notFound");
    }
    // Spending XP raises a field to the rules block's cap at most; the
    // DM's changes have none. Named, so the sheet can say which field.
    const cap = (await loadRules()).maxPointsPerFieldViaXp;
    const data = CharacterDataSchema.parse(char.data ?? {});
    const over = overXpCap(data.attributes, parsed.data.attributes ?? {}, cap) ?? overXpCap(data.skills, parsed.data.skills ?? {}, cap);
    if (over !== null) {
      return codedError(400, "xpFieldCap", { field: over, max: cap });
    }
    return codedError(400, "notEnoughXp");
  }

  return NextResponse.json(updated);
});
