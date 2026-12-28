import { randomInt } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { StealActionSchema } from "@/lib/schemas/character";
import { getStealView, markTheftTriesSeen, stealClose, stealOpen, stealTake } from "@/lib/db/queries/steal";
import { CodedHttpError, parseBody, parseId, requireApiUser, withApi } from "@/lib/api/route-helpers";
import { stealRules } from "@/lib/domain/steal";
import { loadActiveSystem } from "@/systems/load";

type Params = { params: Promise<{ id: string }> };

// Stealing from companions, by the character's owner only: the view
// of the steal dialog (companions, the open bag's names, the try, and how
// many failed tries against the character its owner has not read), the
// two rolls, which the server makes, and the close: the dialog closed with a
// bag open, which ends the try (no roll; harmless with no bag open). The DM's
// log is /api/campaigns/{id}/thefts.

export const GET = withApi(async (_req: NextRequest, { params }: Params): Promise<NextResponse> => {
  const user = await requireApiUser();
  const id = parseId((await params).id);
  const system = await loadActiveSystem();
  const view = await getStealView(id, user.id, stealRules(system.rules));
  if (!view) throw new CodedHttpError(404, "notFound");
  return NextResponse.json(view);
});

export const POST = withApi(async (req: NextRequest, { params }: Params): Promise<NextResponse> => {
  const user = await requireApiUser();
  const id = parseId((await params).id);
  const action = await parseBody(req, StealActionSchema);
  if (action.action === "seen") {
    if (!(await markTheftTriesSeen(id, user.id))) throw new CodedHttpError(404, "notFound");
    return NextResponse.json({ success: true });
  }
  const system = await loadActiveSystem();
  const steal = stealRules(system.rules);
  // Closing always works, also in a game that has since lost its steal rules.
  if (action.action === "close") return NextResponse.json(await stealClose(id, user.id, steal));
  if (!steal) throw new CodedHttpError(409, "stealNotInGame");
  const roll = (sides: number): number => randomInt(1, sides + 1);
  const result = action.action === "open" ? await stealOpen(id, user.id, action.targetId, steal, roll) : await stealTake(id, user.id, action.item, steal, roll);
  return NextResponse.json(result);
});
