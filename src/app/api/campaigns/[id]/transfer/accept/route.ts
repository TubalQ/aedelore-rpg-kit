import { NextRequest, NextResponse } from "next/server";
import { acceptCampaignTransfer } from "@/lib/db/queries/campaign-transfer";
import { parseId, requireSessionUser, withApi } from "@/lib/api/route-helpers";

type Params = { params: Promise<{ id: string }> };

/** The member the open offer is for takes the campaign over and becomes its DM. */
export const POST = withApi(async (_req: NextRequest, { params }: Params): Promise<NextResponse> => {
  const user = await requireSessionUser();
  const campaignId = parseId((await params).id);
  await acceptCampaignTransfer(campaignId, user.id);
  return NextResponse.json({ campaignId });
});
