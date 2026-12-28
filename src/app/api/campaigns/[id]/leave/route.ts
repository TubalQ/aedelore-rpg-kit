import { NextRequest, NextResponse } from "next/server";
import { apiAuth as auth } from "@/lib/auth/api-auth";
import { leaveCampaign } from "@/lib/db/queries/campaigns";
import { withApi, parseId, codedError } from "@/lib/api/route-helpers";

type Params = { params: Promise<{ id: string }> };

export const DELETE = withApi(async (
  _req: NextRequest,
  { params }: Params,
): Promise<NextResponse> => {
  const session = await auth();
  if (!session?.user?.id) {
    return codedError(401, "unauthorized");
  }

  const { id } = await params;
  const left = await leaveCampaign(parseId(id), session.user.id);
  if (!left) return codedError(404, "notCampaignMember");

  return NextResponse.json({ success: true });
});
