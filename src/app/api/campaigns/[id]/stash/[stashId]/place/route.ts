import { NextRequest, NextResponse } from "next/server";
import { CodedHttpError, parseBody, withApi } from "@/lib/api/route-helpers";
import { PlaceStashEntrySchema } from "@/lib/schemas/stash";
import { placeStashEntry } from "@/lib/db/queries/stash";
import { requireStashEntry } from "@/lib/api/stash-auth";

type Params = { params: Promise<{ id: string; stashId: string }> };

// Place a stash entry in one of the campaign's sessions.
export const POST = withApi(async (req: NextRequest, { params }: Params): Promise<NextResponse> => {
  const { campaignId, stashId } = await requireStashEntry((await params).id, (await params).stashId);
  const placement = await parseBody(req, PlaceStashEntrySchema);
  const result = await placeStashEntry(campaignId, stashId, placement);
  if (result === "not_placeable") throw new CodedHttpError(400, "stashNotPlaceable");
  if (result === "locked") throw new CodedHttpError(409, "sessionLocked");
  if (result === "not_found") throw new CodedHttpError(404, "sessionNotInCampaign");
  return NextResponse.json({ success: true }, { status: 201 });
});
