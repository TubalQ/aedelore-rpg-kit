import { NextRequest, NextResponse } from "next/server";
import { apiAuth as auth } from "@/lib/auth/api-auth";
import { getCampaignCharacters } from "@/lib/db/queries/campaigns";
import { withApi, parseId, codedError } from "@/lib/api/route-helpers";

type Params = { params: Promise<{ id: string }> };

export const GET = withApi(async (
  _req: NextRequest,
  { params }: Params,
): Promise<NextResponse> => {
  const session = await auth();
  if (!session?.user?.id) {
    return codedError(401, "unauthorized");
  }

  const { id } = await params;
  const campaignId = parseId(id);

  const characters = await getCampaignCharacters(campaignId, session.user.id);
  if (characters === null) {
    return codedError(404, "campaignNotFound");
  }

  return NextResponse.json(characters);
});
