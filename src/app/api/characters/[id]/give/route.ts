import { NextRequest, NextResponse } from "next/server";
import { PlayerGiveSchema } from "@/lib/schemas/character";
import { parseBody, parseId, requireApiUser, withApi } from "@/lib/api/route-helpers";
import { playerGiveItem } from "@/lib/db/queries/player-give";

type Params = { params: Promise<{ id: string }> };

// The owner gives a quest item, DM equipment or something from the pack to
// another character in the same campaign. Always a move; the query
// checks ownership, the campaign and what the character holds, and throws the
// coded errors (lib/db/queries/player-give.ts).
export const POST = withApi(async (req: NextRequest, { params }: Params): Promise<NextResponse> => {
  const user = await requireApiUser();
  const id = parseId((await params).id);
  const input = await parseBody(req, PlayerGiveSchema);
  await playerGiveItem(id, user.id, input);
  return NextResponse.json({ ok: true });
});
