import { NextRequest, NextResponse } from "next/server";
import { getReadyCampaignView } from "@/lib/db/queries/ready-campaigns";
import { CodedHttpError, parseId, requireApiUser, withApi } from "@/lib/api/route-helpers";

type Params = { params: Promise<{ id: string }> };

// One published ready campaign to read before an import: its sessions'
// planning and its stash. A draft is not found, for its admin too.
export const GET = withApi(async (_req: NextRequest, { params }: Params): Promise<NextResponse> => {
  await requireApiUser();
  const id = parseId((await params).id);
  const view = await getReadyCampaignView(id);
  if (!view) throw new CodedHttpError(404, "readyCampaignNotFound");
  return NextResponse.json(view);
});
