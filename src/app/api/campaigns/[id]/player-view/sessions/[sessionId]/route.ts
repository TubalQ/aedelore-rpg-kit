import { NextRequest, NextResponse } from "next/server";
import { apiAuth as auth } from "@/lib/auth/api-auth";
import { getPlayerSessionView } from "@/lib/db/queries/campaigns";
import { withApi, parseId, codedError } from "@/lib/api/route-helpers";

type Params = { params: Promise<{ id: string; sessionId: string }> };

/**
 * One session as the player is shown it, the same as in the whole player
 * view: the player's page reads a locked session's content here when its
 * card is opened. 404 for anyone outside the campaign and while it is
 * in the trash, and for a session the players do not see (a draft, another
 * campaign's, in the trash).
 */
export const GET = withApi(async (_req: NextRequest, { params }: Params): Promise<NextResponse> => {
  const session = await auth();
  if (!session?.user?.id) {
    return codedError(401, "unauthorized");
  }

  const p = await params;
  const campaignId = parseId(p.id);
  const sessionId = parseId(p.sessionId, "session id");
  const view = await getPlayerSessionView(campaignId, sessionId, session.user.id);
  if (!view) return codedError(404, "notCampaignMember");
  if (!view.session) return codedError(404, "sessionNotShown");
  return NextResponse.json(view.session);
});
