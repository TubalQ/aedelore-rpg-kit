import { NextRequest, NextResponse } from "next/server";
import { apiAuth as auth } from "@/lib/auth/api-auth";
import { getExcludedPlayers } from "@/lib/db/queries/campaigns";
import { withApi, parseId, codedError } from "@/lib/api/route-helpers";

type Params = { params: Promise<{ id: string }> };

/** The players the DM has removed and excluded from the campaign. */
export const GET = withApi(async (_req: NextRequest, { params }: Params): Promise<NextResponse> => {
  const session = await auth();
  if (!session?.user?.id) {
    return codedError(401, "unauthorized");
  }

  const { id } = await params;
  const excluded = await getExcludedPlayers(parseId(id), session.user.id);
  if (!excluded) {
    return codedError(404, "campaignNotFound");
  }
  return NextResponse.json(excluded);
});
