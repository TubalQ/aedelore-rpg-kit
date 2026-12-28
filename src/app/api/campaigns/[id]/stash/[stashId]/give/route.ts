import { NextRequest, NextResponse } from "next/server";
import { CodedHttpError, parseBody, withApi } from "@/lib/api/route-helpers";
import { GiveStashEntrySchema } from "@/lib/schemas/stash";
import { giveStashEntry, requireStashEntry } from "@/lib/api/stash-auth";

type Params = { params: Promise<{ id: string; stashId: string }> };

// Hand a stash entry to a character in the campaign (the entry stays in the stash).
export const POST = withApi(async (req: NextRequest, { params }: Params): Promise<NextResponse> => {
  const { campaignId, userId, entry } = await requireStashEntry((await params).id, (await params).stashId);
  const { characterId } = await parseBody(req, GiveStashEntrySchema);
  const result = await giveStashEntry(entry, characterId, userId, campaignId);
  if (!result) throw new CodedHttpError(404, "characterNotInCampaign");
  return NextResponse.json({ success: true });
});
