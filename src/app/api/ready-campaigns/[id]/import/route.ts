import { NextRequest, NextResponse } from "next/server";
import { importReadyCampaign } from "@/lib/db/queries/ready-campaigns";
import { parseId, requireApiUser, withApi } from "@/lib/api/route-helpers";

type Params = { params: Promise<{ id: string }> };

// Import a published ready campaign: a new campaign of the user's, as
// its DM. The campaign limit and the data budget apply (409, 413).
export const POST = withApi(async (_req: NextRequest, { params }: Params): Promise<NextResponse> => {
  const user = await requireApiUser();
  const id = parseId((await params).id);
  return NextResponse.json(await importReadyCampaign(id, user.id), { status: 201 });
}, { gameData: false });
