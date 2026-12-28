import { NextRequest, NextResponse } from "next/server";
import { clearTheftLog, getCampaignThefts } from "@/lib/db/queries/steal";
import { CodedHttpError, parseId, requireApiUser, withApi } from "@/lib/api/route-helpers";

type Params = { params: Promise<{ id: string }> };

// The DM's log of every steal roll in the campaign: who, from whom,
// what, the roll and the DC, newest first. The DM clears it; a failed
// roll its target has not seen yet stays until the target has read it.
export const GET = withApi(async (_req: NextRequest, { params }: Params): Promise<NextResponse> => {
  const user = await requireApiUser();
  const campaignId = parseId((await params).id);
  const thefts = await getCampaignThefts(campaignId, user.id);
  if (!thefts) throw new CodedHttpError(404, "notFound");
  return NextResponse.json({ thefts });
});

export const DELETE = withApi(async (_req: NextRequest, { params }: Params): Promise<NextResponse> => {
  const user = await requireApiUser();
  const campaignId = parseId((await params).id);
  const cleared = await clearTheftLog(campaignId, user.id);
  if (!cleared) throw new CodedHttpError(404, "notFound");
  return NextResponse.json(cleared);
});
