import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { apiAuth as auth } from "@/lib/auth/api-auth";
import { getPlayerCampaignSummaryView, getPlayerCampaignView } from "@/lib/db/queries/campaigns";
import { SessionListQuerySchema } from "@/lib/schemas/session";
import { filterSessionForPlayer } from "@/lib/session/player-view";
import { HttpError, withApi, parseId, codedError } from "@/lib/api/route-helpers";

type Params = { params: Promise<{ id: string }> };

// The player's page asks for ?view=summary: the locked sessions without their
// content, which it reads from player-view/sessions/[sessionId] when a card is
// opened. Without it the answer has every session whole, which the MCP
// reads.
export const GET = withApi(async (req: NextRequest, { params }: Params): Promise<NextResponse> => {
  const session = await auth();
  if (!session?.user?.id) {
    return codedError(401, "unauthorized");
  }

  const { id } = await params;
  const campaignId = parseId(id);
  const query = SessionListQuerySchema.safeParse(Object.fromEntries(req.nextUrl.searchParams));
  if (!query.success) throw new HttpError(400, "Validation failed", z.flattenError(query.error));

  if (query.data.view === "summary") {
    const summary = await getPlayerCampaignSummaryView(campaignId, session.user.id);
    return summary ? NextResponse.json(summary) : codedError(404, "notCampaignMember");
  }

  const view = await getPlayerCampaignView(campaignId, session.user.id);
  if (!view) {
    return codedError(404, "notCampaignMember");
  }

  // The player's character decides by its id; its name only matches
  // entries stored before ids.
  const viewer = view.myCharacter ? { id: view.myCharacter.id, name: view.myCharacter.name } : null;

  const filteredSessions = view.sessions.map((s) => ({
    id: s.id,
    sessionNumber: s.sessionNumber,
    title: s.title,
    date: s.date,
    status: s.status,
    state: s.state,
    data: filterSessionForPlayer(s.data, viewer, s.state),
  }));

  return NextResponse.json({
    campaign: view.campaign,
    party: view.party,
    myCharacter: view.myCharacter,
    sessions: filteredSessions,
  });
});
