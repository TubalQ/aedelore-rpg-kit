import { NextRequest, NextResponse } from "next/server";
import { apiAuth as auth, sessionAuth } from "@/lib/auth/api-auth";
import { restoreCampaign, permanentDeleteCampaign } from "@/lib/db/queries/campaigns";
import { isCatalogCampaign } from "@/lib/db/queries/ready-campaigns";
import { assertRestoreUnderCount } from "@/lib/api/limits";
import { withApi, parseId, codedError } from "@/lib/api/route-helpers";

type Params = { params: Promise<{ id: string }> };

export const POST = withApi(async (_req: NextRequest, { params }: Params): Promise<NextResponse> => {
  const session = await auth();
  if (!session?.user?.id) {
    return codedError(401, "unauthorized");
  }

  const { id } = await params;
  const campaignId = parseId(id);
  // The restored campaign must fit under the limit, or trash, create
  // and restore would pass it. A ready campaign in the catalog is not counted
  // against it, so its restore is not checked.
  if (!(await isCatalogCampaign(campaignId, session.user.id, { trashed: true }))) {
    await assertRestoreUnderCount("campaigns", session.user.id);
  }
  const result = await restoreCampaign(campaignId, session.user.id);
  if (!result) {
    return codedError(404, "notFound");
  }
  return NextResponse.json(result);
});

export const DELETE = withApi(async (_req: NextRequest, { params }: Params): Promise<NextResponse> => {
  // Emptying the trash for good is the browser session's alone, never an MCP token's.
  const session = await sessionAuth();
  if (!session?.user?.id) {
    return codedError(401, "unauthorized");
  }

  const { id } = await params;
  const result = await permanentDeleteCampaign(parseId(id), session.user.id);
  if (!result) {
    return codedError(404, "notFound");
  }
  return new NextResponse(null, { status: 204 });
});
