import { NextRequest, NextResponse } from "next/server";
import { CampaignTransferOfferSchema } from "@/lib/schemas/campaign";
import { closeCampaignTransfer, offerCampaignTransfer } from "@/lib/db/queries/campaign-transfer";
import { parseBody, parseId, requireSessionUser, withApi } from "@/lib/api/route-helpers";

type Params = { params: Promise<{ id: string }> };

// Handing a campaign over is done in the browser, by the
// person at the keyboard: an MCP token reaches none of these routes.

/** The DM offers the campaign to one of its members. */
export const POST = withApi(async (req: NextRequest, { params }: Params): Promise<NextResponse> => {
  const user = await requireSessionUser();
  const campaignId = parseId((await params).id);
  const { userId } = await parseBody(req, CampaignTransferOfferSchema);
  const offer = await offerCampaignTransfer(campaignId, user.id, userId);
  return NextResponse.json(offer, { status: 201 });
});

/** The DM withdraws the open offer, or the member it is for declines it. */
export const DELETE = withApi(async (_req: NextRequest, { params }: Params): Promise<NextResponse> => {
  const user = await requireSessionUser();
  const campaignId = parseId((await params).id);
  const closed = await closeCampaignTransfer(campaignId, user.id);
  return NextResponse.json({ closed });
});
