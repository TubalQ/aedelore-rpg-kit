import { NextRequest, NextResponse } from "next/server";
import { readChatSummary, setChatPaused } from "@/lib/db/queries/chat";
import { CodedHttpError, parseBody, parseId, requireSessionUser, withApi } from "@/lib/api/route-helpers";
import { ChatPauseSchema, type ChatSummary } from "@/lib/schemas/chat";

type Params = { params: Promise<{ id: string }> };

// The campaign chat is for the people at the table: the browser
// session only, never an MCP token (requireSessionUser; the routes are not in
// bearer-routes.ts either, so the proxy refuses a token before this runs).

/** The reader's conversations in the campaign, the others in it, what is unread and whom they have blocked. */
export const GET = withApi(async (_req: NextRequest, { params }: Params): Promise<NextResponse<ChatSummary>> => {
  const user = await requireSessionUser();
  const campaignId = parseId((await params).id);
  const summary = await readChatSummary(campaignId, user.id);
  if (!summary) throw new CodedHttpError(404, "campaignNotFound");
  return NextResponse.json(summary);
}, { gameData: false });

/** The DM pauses the chat or turns it back on, and gets their summary. */
export const PATCH = withApi(async (req: NextRequest, { params }: Params): Promise<NextResponse<ChatSummary>> => {
  const user = await requireSessionUser();
  const campaignId = parseId((await params).id);
  const input = await parseBody(req, ChatPauseSchema);
  return NextResponse.json(await setChatPaused(campaignId, user.id, input.paused));
}, { gameData: false });
